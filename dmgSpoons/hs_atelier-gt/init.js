// hs_atelier-gt — save the window layout of the current Space of each display under a name,
// and restore it later.
//
// Layouts are kept in one JSON file meant to be edited by hand and shared between computers.
// A layout applies to any computer whose displays have the same resolutions as the ones it was
// saved with; display names and identifiers are recorded but not compared.
//
// Each saved window is a slot: an application, a title written as a regular expression, a
// display and a frame on it. Restoring assigns each application's current windows to its slots
// in three passes:
//
//   1. Title: each slot takes the frontmost window whose title matches its regular expression.
//   2. Position: each remaining slot takes a remaining window already within
//      config.positionTolerance of its frame, whatever its title. That window is not moved.
//   3. Most recent: the remaining slots take the remaining windows, front to back.
//
// The position pass comes before the third so that a window already in its slot is not moved
// to another slot, and replaced by another window, when both windows' titles have changed.
//
// Windows of applications not in the layout are never touched, and an application's windows
// beyond its number of slots stay where they are. Slots that no window takes are reported.
// Only standard windows on the current Space of each display are saved or moved; minimized and
// fullscreen windows, and windows on other Spaces, are not touched.


// MARK: - User-configurable settings

const config = {
    // The layout file. A leading ~ is the home directory. Its directory is created when a
    // layout is first written.
    layoutFile: "~/sync/roam/hs2/atelier.json",

    // Applications whose windows are never saved or moved, by bundle identifier or by name.
    appsExcluded: ["net.tenshu.Hammerspoon-2"],

    // When a list, only these applications' windows are saved or moved, by bundle identifier
    // or by name. null means every application.
    appsIncluded: null,

    // How far, in points, each edge of a window may be from a slot's frame for the window to
    // count as already in that slot. Terminals and editors size their windows in whole
    // character cells, so a restored window rarely lands exactly on the saved frame.
    positionTolerance: 20,

    // Seconds to wait for an application launched by a restore to open its windows.
    launchTimeout: 15,

    // Whether a restore also puts the windows back in their saved front-to-back order. Doing
    // so focuses each window in turn, from the back to the front.
    stackingRestore: true
}

// MARK: - State

const FILE_VERSION = 1

// The timer that waits for launched applications, held so that it is not collected while it
// runs and so that stop() can end it.
let launchTimer = null

// MARK: - Helpers

/** hs_interactive-gt, which provides the prompts. */
function interactive() {
    const spoon = hs.spoons["hs_interactive-gt"]
    if (!spoon) throw new Error("hs_atelier-gt needs hs_interactive-gt to be loaded first")
    return spoon
}

/** Show a message for a few seconds, and write it to the console. */
function report(message, seconds) {
    console.log(`[hs_atelier-gt] ${message}`)
    hs.ui.alert(`atelier: ${message}`).duration(seconds || 3).show()
}

/** config.layoutFile with a leading ~ expanded. */
function layoutFilePath() {
    const path = config.layoutFile
    if (path === "~" || path.startsWith("~/")) return hs.fs.homeDirectory() + path.slice(1)
    return path
}

/** The directory part of a path. */
function directoryOf(path) {
    const index = path.lastIndexOf("/")
    return index > 0 ? path.slice(0, index) : "/"
}

/** A title as a regular expression that matches exactly that title. */
function titleToRegex(title) {
    return "^" + String(title || "").replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "$"
}

/** A slot's title as a RegExp, or null when it is not a valid regular expression. */
function slotRegex(slot) {
    try {
        return new RegExp(slot.title)
    } catch (e) {
        return null
    }
}

/** The text of a display's resolution, such as "1920×1080". */
function resolutionText(display) {
    return `${display.width}×${display.height}`
}

// MARK: - Layout file

/** Whether a value is a plain object, not null and not an array. */
function isObject(value) {
    return value !== null && typeof value === "object" && !Array.isArray(value)
}

/** Whether a value is a finite number, and above zero when positive is true. */
function isNumber(value, positive) {
    return typeof value === "number" && Number.isFinite(value) && (!positive || value > 0)
}

/**
 * What is wrong with a layout read from the file, so that a restore never acts on a layout it
 * cannot read, and the user is told which entry to fix.
 *
 * A title that is not a valid regular expression is not listed: slotsAssign() reports it, and
 * the slot can still be filled by the position and most recent passes.
 *
 * @param {*} layout One value of the file's "layouts" object.
 * @returns {string[]} One message for each problem; empty when the layout is valid.
 */
function layoutProblems(layout) {
    if (!isObject(layout)) return ["is not an object"]
    const problems = []

    const displays = layout.displays
    if (!Array.isArray(displays) || !displays.length) {
        problems.push(`"displays" is not a list of at least one display`)
    } else {
        displays.forEach((d, i) => {
            if (!isObject(d)) {
                problems.push(`display ${i} is not an object`)
            } else if (!isNumber(d.width, true) || !isNumber(d.height, true) || !isNumber(d.x) || !isNumber(d.y)) {
                problems.push(`display ${i} needs numbers "width", "height", "x" and "y"`)
            }
        })
    }

    if (!Array.isArray(layout.windows)) {
        problems.push(`"windows" is not a list`)
        return problems
    }
    const displayCount = Array.isArray(displays) ? displays.length : 0
    layout.windows.forEach((w, i) => {
        const label = isObject(w) && typeof w.app === "string" ? `window ${i} (${w.app})` : `window ${i}`
        if (!isObject(w)) {
            problems.push(`${label} is not an object`)
            return
        }
        if (typeof w.bundleID !== "string" || !w.bundleID) problems.push(`${label}: "bundleID" is not a string`)
        if (typeof w.title !== "string") problems.push(`${label}: "title" is not a string`)
        if (!Number.isInteger(w.display) || w.display < 0 || w.display >= displayCount) {
            problems.push(`${label}: display ${JSON.stringify(w.display)} does not exist`)
        }
        const f = w.frame
        if (!isObject(f) || !isNumber(f.x) || !isNumber(f.y) || !isNumber(f.w, true) || !isNumber(f.h, true)) {
            problems.push(`${label}: "frame" needs numbers "x", "y", "w" and "h", the last two above zero`)
        }
        if (w.focused !== undefined && typeof w.focused !== "boolean") problems.push(`${label}: "focused" is not true or false`)
    })
    return problems
}

/**
 * Read the layout file.
 *
 * Only the file as a whole is checked here. Each layout is checked with layoutProblems() where
 * it is used, so that one layout with a mistake does not make the others unusable.
 *
 * @returns {object} `{version, layouts}`. A missing file gives no layouts.
 * @throws {Error} When the file exists and cannot be read, is not valid JSON, has no
 *         "layouts" object, or was written by a newer version of this Spoon. Such a file is
 *         never written, so that a mistake made while editing it is not lost.
 */
function fileRead() {
    const path = layoutFilePath()
    if (!hs.fs.exists(path)) return { version: FILE_VERSION, layouts: {} }
    const text = hs.fs.read(path)
    if (typeof text !== "string") throw new Error(`cannot read ${path}`)
    let data
    try {
        data = JSON.parse(text)
    } catch (e) {
        throw new Error(`${path} is not valid JSON: ${e.message}`)
    }
    if (!isObject(data) || !isObject(data.layouts)) {
        throw new Error(`${path} has no "layouts" object`)
    }
    if (data.version !== undefined && !(isNumber(data.version) && data.version <= FILE_VERSION)) {
        throw new Error(`${path} has version ${JSON.stringify(data.version)}; this Spoon reads version ${FILE_VERSION}`)
    }
    return data
}

/** A layout from the file, or an Error naming what is wrong with it. */
function layoutGet(data, name) {
    const layout = data.layouts[name]
    if (layout === undefined) throw new Error(`no layout named "${name}"`)
    const problems = layoutProblems(layout)
    if (problems.length) {
        for (const problem of problems) console.error(`[hs_atelier-gt] layout "${name}": ${problem}`)
        const more = problems.length > 1 ? ` (and ${problems.length - 1} more, listed in the console)` : ""
        throw new Error(`layout "${name}" is invalid: ${problems[0]}${more}`)
    }
    return layout
}

/**
 * Write the layout file, with two-space indentation.
 *
 * The new contents are written to a temporary file first. The previous file is kept as
 * <file>.bak, and the temporary file then takes its place. hs.fs.move refuses to replace an
 * existing file, which is why the previous file is moved aside rather than overwritten.
 */
function fileWrite(data) {
    const path = layoutFilePath()
    const backup = `${path}.bak`
    const temporary = `${path}.tmp`
    const directory = directoryOf(path)
    if (!hs.fs.isDirectory(directory) && !hs.fs.mkdir(directory)) {
        throw new Error(`cannot create ${directory}`)
    }

    data.version = FILE_VERSION
    if (!hs.fs.write(temporary, JSON.stringify(data, null, 2) + "\n", false)) {
        throw new Error(`cannot write ${temporary}`)
    }
    if (hs.fs.exists(path)) {
        if (hs.fs.exists(backup) && !hs.fs.deletePath(backup)) {
            throw new Error(`cannot delete the old backup ${backup}`)
        }
        if (!hs.fs.move(path, backup)) {
            throw new Error(`cannot move ${path} to ${backup}: ${hs.fs.lastError && hs.fs.lastError.message}`)
        }
    }
    if (!hs.fs.move(temporary, path)) {
        throw new Error(`cannot move ${temporary} to ${path}: ${hs.fs.lastError && hs.fs.lastError.message}`)
    }
}

// MARK: - Displays

/** The connected displays, each with its screen, name, resolution and position. */
function displaysCurrent() {
    return hs.screen.all().map((screen) => {
        const frame = screen.fullFrame
        return { screen: screen, name: screen.name, width: frame.w, height: frame.h, x: frame.x, y: frame.y }
    })
}

/**
 * Pair each saved display with a connected display of the same resolution.
 *
 * Displays of the same resolution are paired by their position: both lists are sorted from
 * left to right, then from top to bottom, and paired in that order.
 *
 * @param {object[]} saved The layout's displays.
 * @param {object[]} current displaysCurrent().
 * @returns {{screens: object[]}|{reason: string}} The screen for each saved display, by its
 *          index, or the reason the displays do not match.
 */
function displaysMatch(saved, current) {
    if (saved.length !== current.length) {
        return { reason: `saved with ${saved.length} displays, ${current.length} connected` }
    }
    const byPosition = (a, b) => (a.x - b.x) || (a.y - b.y)
    const groups = new Map()
    const group = (key) => {
        if (!groups.has(key)) groups.set(key, { saved: [], current: [] })
        return groups.get(key)
    }
    saved.forEach((display, index) => group(resolutionText(display)).saved.push({ ...display, index }))
    current.forEach((display) => group(resolutionText(display)).current.push(display))

    const screens = []
    for (const [resolution, pair] of groups) {
        if (pair.saved.length !== pair.current.length) {
            return { reason: `saved with ${pair.saved.length} displays of ${resolution}, ${pair.current.length} connected` }
        }
        pair.saved.sort(byPosition)
        pair.current.sort(byPosition)
        pair.saved.forEach((display, i) => { screens[display.index] = pair.current[i].screen })
    }
    return { screens }
}

// MARK: - Windows

/**
 * What identifies an application in a slot: its bundle identifier, or its name when it has
 * none, as a process started from a command-line tool such as osascript.
 */
function appKey(app) {
    return app.bundleID || app.name
}

/** Whether a layout may save or move an application's windows. */
function appAllowed(app) {
    const listed = (list) => list.includes(app.bundleID) || list.includes(app.name)
    if (listed(config.appsExcluded)) return false
    return !config.appsIncluded || listed(config.appsIncluded)
}

/**
 * The windows a layout may save or move, from front to back: standard, not minimized, not
 * fullscreen, on the current Space of a display, of an application allowed by appAllowed().
 *
 * The order comes from HSSpace.windowIDs(), which lists a Space's windows front to back.
 * hs.window.orderedWindows() is not used: it lists every window of the focused application
 * first, then those of each other application. The display with the focused window comes
 * first, so that its windows count as the most recent.
 *
 * @param {object} [focused] The window that had focus, when the caller recorded it earlier.
 */
function windowsEligible(focused) {
    const front = focused || hs.window.focusedWindow()
    const frontUUID = front && front.screen ? front.screen.uuid : null
    const screens = hs.screen.all().sort((a, b) => (b.uuid === frontUUID) - (a.uuid === frontUUID))

    const result = []
    for (const screen of screens) {
        const space = screen.currentSpace
        if (!space) continue
        for (const id of space.windowIDs()) {
            try {
                const win = hs.window.forID(id)
                if (!win) continue
                const app = win.application
                if (!app || !appKey(app) || !appAllowed(app)) continue
                if (!win.isStandard || win.isMinimized || win.isFullscreen) continue
                if (!win.screen) continue
                result.push(win)
            } catch (e) {
                // Usually a window that closed while being read. It is skipped, and logged in
                // case it is something else.
                console.log(`[hs_atelier-gt] window ${id} skipped: ${e.message}`)
            }
        }
    }
    return result
}

/** The absolute frame of a slot, given the screen of each saved display. */
function slotFrame(slot, screens) {
    const origin = screens[slot.display].fullFrame
    return new HSRect(origin.x + slot.frame.x, origin.y + slot.frame.y, slot.frame.w, slot.frame.h)
}

/**
 * Assign windows to a layout's slots, without moving anything. See the passes described at the
 * top of this file.
 *
 * @param {object[]} slots The layout's windows.
 * @param {object[]} windows windowsEligible(), front to back.
 * @param {object[]|null} screens The screen of each saved display, or null when the displays
 *        do not match, in which case the position pass is skipped.
 * @returns {{assigned: Map, invalid: object[]}} For each slot index assigned, `{win, how}`,
 *          where how is "title", "position" or "recent"; and the slots whose title is not a
 *          valid regular expression. A slot with an invalid title still takes part in the
 *          position and most recent passes.
 */
function slotsAssign(slots, windows, screens) {
    const assigned = new Map()
    const taken = new Set()
    const invalid = []
    const tolerance = config.positionTolerance
    const free = (slot) => windows.filter((w) => !taken.has(w.id) && appKey(w.application) === slot.bundleID)
    const assign = (index, win, how) => {
        assigned.set(index, { win, how })
        taken.add(win.id)
    }

    // Pass 1: the frontmost window of the slot's application whose title matches.
    slots.forEach((slot, index) => {
        const regex = slotRegex(slot)
        if (!regex) {
            invalid.push(slot)
            return
        }
        const win = free(slot).find((w) => regex.test(w.title || ""))
        if (win) assign(index, win, "title")
    })

    // Pass 2: a window of the slot's application already at the slot's frame.
    if (screens) {
        slots.forEach((slot, index) => {
            if (assigned.has(index)) return
            const target = slotFrame(slot, screens)
            let best = null
            let bestDistance = Infinity
            for (const win of free(slot)) {
                const f = win.frame
                const d = [f.x - target.x, f.y - target.y, f.w - target.w, f.h - target.h].map(Math.abs)
                if (d.some((v) => v > tolerance)) continue
                const distance = d.reduce((a, b) => a + b, 0)
                if (distance < bestDistance) {
                    best = win
                    bestDistance = distance
                }
            }
            if (best) assign(index, best, "position")
        })
    }

    // Pass 3: the frontmost remaining window of the slot's application.
    slots.forEach((slot, index) => {
        if (assigned.has(index)) return
        const win = free(slot)[0]
        if (win) assign(index, win, "recent")
    })

    return { assigned, invalid }
}

/**
 * Whether a window is within config.positionTolerance of a frame, so that moving it there
 * would change nothing visible.
 */
function frameNear(win, target) {
    const f = win.frame
    return [f.x - target.x, f.y - target.y, f.w - target.w, f.h - target.h]
        .every((v) => Math.abs(v) <= config.positionTolerance)
}

// MARK: - Capture

/**
 * Record the displays and the eligible windows.
 *
 * @param {object} [focused] The window that had focus. hs_interactive-gt records it before its
 *        chooser opens; after that, hs.window.focusedWindow() no longer returns it. A layout
 *        saved from the command chooser had no focused window until this was passed.
 * @returns {{layout: object, windows: object[]}} The layout as it is stored, and the window
 *          each of its slots came from, by the same index.
 */
function layoutCapture(focused) {
    const displays = displaysCurrent()
    const front = focused || hs.window.focusedWindow()
    const focusedID = front ? front.id : null
    const windows = []
    const slots = []

    for (const win of windowsEligible(front)) {
        const uuid = win.screen.uuid
        const display = displays.findIndex((d) => d.screen.uuid === uuid)
        if (display < 0) continue
        const f = win.frame
        const app = win.application
        const slot = {
            app: app.name,
            bundleID: appKey(app),
            title: titleToRegex(win.title),
            display: display,
            frame: {
                x: Math.round(f.x - displays[display].x),
                y: Math.round(f.y - displays[display].y),
                w: Math.round(f.w),
                h: Math.round(f.h)
            }
        }
        if (win.id === focusedID) slot.focused = true
        slots.push(slot)
        windows.push(win)
    }

    const layout = {
        saved: new Date().toISOString(),
        displays: displays.map((d) => ({ name: d.name, width: d.width, height: d.height, x: d.x, y: d.y })),
        windows: slots
    }
    return { layout, windows }
}

// MARK: - Choosers

/**
 * The layouts as chooser rows. An invalid layout is listed too, with what is wrong with it, so
 * that it does not disappear from the chooser without explanation; choosing it reports the
 * problem.
 *
 * @param {object} data fileRead().
 * @param {boolean} matchingOnly Leave out the valid layouts whose displays do not match the
 *        connected ones.
 * @returns {{rows: object[], hidden: number}} Rows of `{text, subText, value}`, sorted by name,
 *          and how many layouts were left out because their displays differ.
 */
function layoutChoices(data, matchingOnly) {
    const current = displaysCurrent()
    const rows = []
    let hidden = 0
    for (const name of Object.keys(data.layouts).sort()) {
        const layout = data.layouts[name]
        const problems = layoutProblems(layout)
        if (problems.length) {
            rows.push({ text: name, subText: `invalid: ${problems[0]}`, value: name })
            continue
        }
        const match = displaysMatch(layout.displays, current)
        if (matchingOnly && match.reason) {
            hidden += 1
            continue
        }
        const parts = [
            `${layout.windows.length} windows`,
            layout.displays.map(resolutionText).join(" + "),
            `saved ${String(layout.saved || "").slice(0, 10)}`
        ]
        if (match.reason) parts.push(`displays differ: ${match.reason}`)
        rows.push({ text: name, subText: parts.join(" · "), value: name })
    }
    return { rows, hidden }
}

/**
 * Ask the user to choose a layout.
 *
 * The file is read before the chooser opens. When it cannot be read, the error is thrown to
 * the command, which reports it once; no chooser and no second alert are shown.
 *
 * @returns {Promise<string|null>} The name chosen, or null when there was nothing to choose or
 *          the chooser was cancelled.
 */
async function layoutChoose(placeholder, matchingOnly) {
    const { rows, hidden } = layoutChoices(fileRead(), matchingOnly)
    if (!rows.length) {
        if (hidden) report(`no layout matches these displays; ${hidden} saved for other displays`)
        else report(`no layouts saved in ${layoutFilePath()}`)
        return null
    }
    const ui = interactive()
    return ui.readerRun(ui.readers.choice.prompted, { placeholder: placeholder, choices: rows })
}

/** Ask the user to confirm an action. Resolves to true or false. */
function confirm(text) {
    const ui = interactive()
    return ui.readerRun(ui.readers.choice.prompted, {
        placeholder: text,
        choices: [{ text: text, value: true }, { text: "Cancel", value: false }]
    }).then((value) => value === true)
}

// MARK: - Commands

/**
 * Save the current layout under a name.
 *
 * The windows are recorded before the name is asked for, because the prompt brings
 * Hammerspoon 2 to the front, which changes the focused window and the stacking order. The
 * file is read before the prompt too, so that a file that cannot be read is reported before
 * the user types a name, and read again after it, in case it was edited meanwhile.
 *
 * @param {string} [name] Asked for when omitted.
 * @param {object} [focused] The window that had focus, when the caller recorded it.
 * @returns {Promise<boolean>} Whether the layout was saved.
 */
async function layoutSave(name, focused) {
    try {
        const captured = layoutCapture(focused)
        fileRead()
        if (name === undefined) {
            const ui = interactive()
            name = await ui.readerRun(ui.readers.string.prompted, { name: "Name of the layout" })
        }
        name = name === null ? "" : String(name).trim()
        if (!name) return false

        const data = fileRead()
        if (data.layouts[name] !== undefined && !(await confirm(`Replace layout "${name}"`))) return false
        data.layouts[name] = captured.layout
        fileWrite(data)
        report(`saved "${name}": ${captured.layout.windows.length} windows`)
        return true
    } catch (e) {
        report(`not saved: ${e.message}`, 5)
        return false
    }
}

/**
 * Replace a layout with the current windows and displays.
 *
 * A slot's title regular expression, which the user may have edited, is kept when it matches
 * the title of the window assigned to that slot now. Every other slot gets its window's exact
 * title. An invalid layout can be updated, which repairs it, but its titles cannot be kept, and
 * the report says so.
 *
 * @param {string} [name] Chosen from all the layouts when omitted.
 * @param {object} [focused] The window that had focus, when the caller recorded it.
 * @returns {Promise<boolean>} Whether the layout was updated.
 */
async function layoutUpdate(name, focused) {
    try {
        const captured = layoutCapture(focused)
        if (name === undefined) name = await layoutChoose("Layout to update", false)
        if (!name) return false

        const data = fileRead()
        const old = data.layouts[name]
        if (old === undefined) throw new Error(`no layout named "${name}"`)

        let kept = 0
        const problems = layoutProblems(old)
        if (!problems.length) {
            const match = displaysMatch(old.displays, displaysCurrent())
            const { assigned } = slotsAssign(old.windows, captured.windows, match.screens || null)
            for (const [index, { win }] of assigned) {
                const oldSlot = old.windows[index]
                const regex = slotRegex(oldSlot)
                const newIndex = captured.windows.findIndex((w) => w.id === win.id)
                if (newIndex < 0 || !regex || !regex.test(win.title || "")) continue
                const slot = captured.layout.windows[newIndex]
                if (slot.title !== oldSlot.title) {
                    slot.title = oldSlot.title
                    kept += 1
                }
            }
        } else {
            for (const problem of problems) console.error(`[hs_atelier-gt] layout "${name}": ${problem}`)
        }

        data.layouts[name] = captured.layout
        fileWrite(data)
        let message = `updated "${name}": ${captured.layout.windows.length} windows`
        if (kept) message += `, ${kept} edited titles kept`
        if (problems.length) message += `; the old layout was invalid (${problems[0]}), so no edited titles were kept`
        report(message, problems.length ? 6 : 3)
        return true
    } catch (e) {
        report(`not updated: ${e.message}`, 5)
        return false
    }
}

/**
 * Delete a layout from the file, after confirmation. An invalid layout can be deleted.
 *
 * @param {string} [name] Chosen from all the layouts when omitted.
 * @returns {Promise<boolean>} Whether the layout was deleted.
 */
async function layoutDelete(name) {
    try {
        if (name === undefined) name = await layoutChoose("Layout to delete", false)
        if (!name) return false
        if (!(await confirm(`Delete layout "${name}"`))) return false
        const data = fileRead()
        if (data.layouts[name] === undefined) throw new Error(`no layout named "${name}"`)
        delete data.layouts[name]
        fileWrite(data)
        report(`deleted "${name}"`)
        return true
    } catch (e) {
        report(`not deleted: ${e.message}`, 5)
        return false
    }
}

/**
 * Launch the applications of a layout that are not running, and wait until each has as many
 * eligible windows as it has slots, or until config.launchTimeout.
 *
 * @returns {Promise<{launched: string[], missing: string[], late: string[]}>} The applications
 *          launched, those that are not installed, and those launched that had not opened all
 *          their windows by the timeout.
 */
function appsLaunch(slots) {
    const needed = new Map()
    for (const slot of slots) needed.set(slot.bundleID, (needed.get(slot.bundleID) || 0) + 1)

    const launched = []
    const missing = []
    for (const [bundleID] of needed) {
        // A slot names an application without a bundle identifier by its name.
        if (hs.application.matchingBundleID(bundleID) || hs.application.matchingName(bundleID)) continue
        if (!appAllowed({ bundleID: bundleID, name: bundleID })) continue
        if (!hs.application.pathForBundleID(bundleID)) {
            missing.push(bundleID)
            continue
        }
        hs.application.launchOrFocus(bundleID)
        launched.push(bundleID)
    }
    if (!launched.length) return Promise.resolve({ launched, missing, late: [] })

    const lateList = () => {
        const counts = new Map()
        for (const win of windowsEligible()) {
            const id = appKey(win.application)
            counts.set(id, (counts.get(id) || 0) + 1)
        }
        return launched.filter((id) => (counts.get(id) || 0) < needed.get(id))
    }

    return new Promise((resolve) => {
        if (launchTimer) launchTimer.stop()
        const started = Date.now()
        launchTimer = hs.timer.doEvery(0.5, () => {
            let late
            try {
                late = lateList()
            } catch (e) {
                console.error(`[hs_atelier-gt] waiting for launched applications: ${e.message}`)
                late = launched
            }
            if (late.length && Date.now() - started < config.launchTimeout * 1000) return
            launchTimer.stop()
            launchTimer = null
            resolve({ launched, missing, late })
        })
    })
}

/**
 * Restore a layout.
 *
 * @param {string} [name] Chosen from the layouts whose displays match when omitted.
 * @returns {Promise<object|null>} What was done, `{moved, inPlace, notMoved, launched, late,
 *          missing, notFound, invalid}`, or null when nothing was restored. notMoved counts the
 *          windows that were told to move and are not at their slot afterwards.
 */
async function layoutRestore(name) {
    try {
        if (name === undefined) name = await layoutChoose("Layout to restore", true)
        if (!name) return null

        const layout = layoutGet(fileRead(), name)
        const slots = layout.windows

        const match = displaysMatch(layout.displays, displaysCurrent())
        if (match.reason) {
            report(`"${name}" not restored: ${match.reason}`, 5)
            return null
        }

        const { launched, missing, late } = await appsLaunch(slots)

        // Read again after launching: the launch may have taken a while.
        const screens = displaysMatch(layout.displays, displaysCurrent()).screens
        if (!screens) {
            report(`"${name}" not restored: the displays changed during the restore`, 5)
            return null
        }
        const { assigned, invalid } = slotsAssign(slots, windowsEligible(), screens)

        // A window the position pass assigned is in its slot already, and so is a window
        // that the other passes assigned to the slot it occupies.
        // A window is checked after it is told to move: an application can refuse a frame, or
        // keep a minimum size, and the Accessibility API does not always say so.
        let moved = 0
        let inPlace = 0
        const notMoved = []
        for (const [index, { win, how }] of assigned) {
            const target = slotFrame(slots[index], screens)
            if (how === "position" || frameNear(win, target)) {
                inPlace += 1
                continue
            }
            try {
                win.frame = target
            } catch (e) {
                console.error(`[hs_atelier-gt] ${name}: moving ${slots[index].app} "${win.title}" failed: ${e.message}`)
            }
            if (frameNear(win, target)) {
                moved += 1
            } else {
                const f = win.frame
                console.error(`[hs_atelier-gt] ${name}: ${slots[index].app} "${win.title}" is at ` +
                    `${[f.x, f.y, f.w, f.h].map(Math.round)}, not at its slot ${[target.x, target.y, target.w, target.h]}`)
                notMoved.push(slots[index])
            }
        }

        const focus = (win) => {
            try {
                win.focus()
            } catch (e) {
                console.error(`[hs_atelier-gt] ${name}: focusing "${win.title}" failed: ${e.message}`)
            }
        }
        if (config.stackingRestore) {
            // Saved front to back, so focused from the back to the front.
            const order = [...assigned.keys()].sort((a, b) => b - a)
            for (const index of order) focus(assigned.get(index).win)
        }
        const focusedIndex = slots.findIndex((slot) => slot.focused)
        if (assigned.has(focusedIndex)) focus(assigned.get(focusedIndex).win)

        const notFound = slots.filter((slot, index) => !assigned.has(index) && !invalid.includes(slot))
        for (const slot of notFound) console.log(`[hs_atelier-gt] ${name}: no window for ${slot.app} ${slot.title}`)
        for (const slot of invalid) console.log(`[hs_atelier-gt] ${name}: invalid title regex for ${slot.app}: ${slot.title}`)
        for (const id of missing) console.log(`[hs_atelier-gt] ${name}: ${id} is not installed`)
        for (const id of late) console.log(`[hs_atelier-gt] ${name}: ${id} had not opened all its windows after ${config.launchTimeout} s`)

        const result = {
            moved, inPlace, notMoved: notMoved.length, launched: launched.length, late: late.length,
            missing: missing.length, notFound: notFound.length, invalid: invalid.length
        }
        const parts = [`moved ${moved}`, `in place ${inPlace}`]
        if (notMoved.length) parts.push(`did not move ${notMoved.length}`)
        if (launched.length) parts.push(`launched ${launched.length}`)
        if (late.length) parts.push(`still opening ${late.length}`)
        if (notFound.length) parts.push(`not found ${notFound.length}`)
        if (invalid.length) parts.push(`invalid regex ${invalid.length}`)
        if (missing.length) parts.push(`not installed ${missing.length}`)
        const problem = notMoved.length || late.length || notFound.length || invalid.length || missing.length
        report(`"${name}": ${parts.join(", ")}${problem ? " (details in the console)" : ""}`, problem ? 6 : 4)
        return result
    } catch (e) {
        report(`not restored: ${e.message}`, 5)
        return null
    }
}

/** The names of the saved layouts. */
function layoutNames() {
    return Object.keys(fileRead().layouts).sort()
}

function start() {
    return module.exports
}

/** End a wait for launched applications. */
function stop() {
    if (launchTimer) {
        launchTimer.stop()
        launchTimer = null
    }
    return module.exports
}

module.exports = {
    config,
    layoutSave,
    layoutRestore,
    layoutUpdate,
    layoutDelete,
    layoutNames,
    layoutCapture,
    // Exported for the tests.
    displaysMatch,
    layoutProblems,
    slotsAssign,
    titleToRegex,
    windowsEligible,
    start,
    stop
}
