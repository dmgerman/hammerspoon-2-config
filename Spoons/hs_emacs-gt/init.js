// hs_emacs-gt — Emacs from Hammerspoon 2.
//
// Four things, which were two Spoons in Hammerspoon 1 (hs_emacs_helper and, to come,
// editWithEmacs):
//
//   1. Running elisp through emacsclient, and bringing Emacs forward.
//   2. Forwarding a key to Emacs, so a chord that macOS or another application would
//      otherwise take reaches Emacs instead.
//   3. Showing what Emacs has to say, on screen and in the menu bar.
//   4. Telling Emacs how long the screen has been unlocked.
//
//     const emacs = hs.spoons.load("hs_emacs-gt")
//     emacs.execute("(org-agenda nil \"a\")", { raise: true })
//     emacs.bindKey(["cmd", "ctrl"], "space")
//     emacs.message("saved")
//
// The elisp this Spoon runs is the caller's: nothing here names a function that is not
// part of Emacs itself.

// MARK: - User-configurable settings

const config = {
    emacsClient: "/opt/homebrew/bin/emacsclient",
    bundleID: "org.gnu.Emacs",

    // How long focus() waits for Emacs to come forward, and how often it looks.
    focusTimeout: 1,
    focusPollInterval: 0.05,

    // Report a failed emacsclient on screen as well as in the console.
    alertOnFailure: true,

    // Editing the focused text field in Emacs.
    editing: {
        // Where the focused window's identity is left for Emacs to read.
        infoFile: "/tmp/emacs-everywhere.txt",
        // Opens the editing buffer. Receives the text through the pasteboard.
        openEditor: "(emacs-everywhere)",
        // Put on the pasteboard before falling back to keystrokes, so that an
        // application which ignores them leaves something recognisable behind rather
        // than whatever was on the pasteboard before.
        captureFailureSentinel: "(application did not allow clipboard extraction)",
        // How long the application is given to answer the copy keystrokes.
        captureDelay: 0.2,
        // Between raising an application and focusing one of its windows, and between
        // that and typing into it.
        focusDelay: 0.4,
        // Post a notification naming the window being edited.
        notify: true
    },

    // The on-screen message, in the upper left of the screen.
    message: {
        width: 500,
        height: 120,
        duration: 3,
        font: "Helvetica",
        textSize: 30,
        textColor: "#FFFFFF",
        background: "#000000DD",
        level: "floating"
    },

    // The alert drawn across the middle of the focused window. It is as wide as the window
    // and one line of text high.
    windowAlert: {
        duration: 3,
        textSize: 90,
        textColor: "#FFFFFF",
        background: "#00000080",
        cornerRadius: 10,
        level: "floating"
    },

    // The alert drawn like windowAlert, but which stays until it is clicked. hint is the
    // smaller line beneath the text; an empty string leaves it out.
    dialogAlert: {
        textSize: 90,
        textColor: "#FFFFFF",
        background: "#000000CC",
        cornerRadius: 10,
        level: "floating",
        hint: "Click to dismiss",
        hintSize: 18,
        hintColor: "#FFFFFFAA"
    },

    // The menu bar indicator.
    menubar: {
        enabled: true,
        // Shown when there is nothing to report, and when there is.
        iconEmpty: "🦬",
        iconMessage: "🦄️"
    }
}

// MARK: - State

let menubarItem = null
let messageWindow = null
let messageTimer = null

// Each window alert on screen, with the timer that will remove it. Several can be on
// screen at once, since each lasts its own duration.
const windowAlerts = new Set()

// Each dialog alert on screen. They stay until clicked, so several can accumulate.
const dialogAlerts = new Set()

// When the screen was last unlocked, in milliseconds since the epoch. It starts at the
// time the Spoon was loaded, so that until the first unlock it counts from then.
let unlockTime = Date.now()
const unlockListeners = new Map()

// Keyed by "cmd+ctrl+space". Held, since a hotkey with no reference left stops firing.
const forwardedKeys = new Map()

// Timers are held for the same reason.
const pendingTimers = new Set()

function later(seconds, fn) {
    const timer = hs.timer.doAfter(seconds, () => {
        pendingTimers.delete(timer)
        fn()
    })
    pendingTimers.add(timer)
    return timer
}

// MARK: - Reaching Emacs

/** Whether Emacs is the frontmost application. */
function isFrontmost() {
    const app = hs.application.frontmost()
    return Boolean(app) && app.bundleID === config.bundleID
}

/** Whether Emacs is running at all. */
function isRunning() {
    return Boolean(hs.application.matchingBundleID(config.bundleID))
}

/**
 * Wait for Emacs to come forward.
 *
 * Polls rather than blocking. The Hammerspoon 1 version used a busy-wait, which stopped
 * everything else in Hammerspoon — timers included — for as long as it ran.
 *
 * @param {number} [seconds] How long to wait. Defaults to `config.focusTimeout`.
 * @returns {Promise} Resolves to whether Emacs became frontmost.
 */
function waitForFrontmost(seconds) {
    if (isFrontmost()) return Promise.resolve(true)

    const deadline = Date.now() + (seconds === undefined ? config.focusTimeout : seconds) * 1000

    return new Promise((resolve) => {
        let settled = false

        const finish = (result) => {
            if (settled) return
            settled = true
            poll.stop()
            pendingTimers.delete(poll)
            resolve(result)
        }

        const poll = hs.timer.doEvery(config.focusPollInterval, () => {
            if (isFrontmost()) finish(true)
            else if (Date.now() > deadline) finish(false)
        })
        pendingTimers.add(poll)
    })
}

/**
 * Bring Emacs forward.
 *
 * setFrontmost() rather than launchOrFocus() when Emacs is already running: it raises only
 * Emacs's main window, leaving its other frames where they are, where launchOrFocus brings
 * all of them in front of everything else. It works from a key press, where Hammerspoon is
 * not the frontmost application, which app.activate() did not until Hammerspoon 2 issue
 * #228 was fixed.
 *
 * launchOrFocus() remains the way to start Emacs when it is not running.
 *
 * @returns {Promise} Resolves to whether Emacs is frontmost.
 */
function focus() {
    if (isFrontmost()) return Promise.resolve(true)

    const app = hs.application.matchingBundleID(config.bundleID)
    if (app) app.setFrontmost(false)
    else hs.application.launchOrFocus(config.bundleID)
    return waitForFrontmost()
}

// MARK: - Running elisp

// The Emacs server socket, once it has had to be looked for. Emacs started from the
// Finder does not put its socket where emacsclient looks by default, so the socket is
// found from the running process and remembered until it stops working.
let socketPath = null

/**
 * Find the Emacs server socket belonging to the running Emacs.
 *
 * @returns {Promise} Resolves to the socket's path, or to null.
 */
function discoverSocket() {
    const app = hs.application.matchingBundleID(config.bundleID)
    if (!app) {
        console.error("[hs_emacs-gt] Emacs is not running, so it has no socket")
        return Promise.resolve(null)
    }

    const command = `/usr/sbin/lsof -p ${app.pid} 2>&1 | ` +
        `/usr/bin/grep -Eo '/[^[:space:]]*/emacs[0-9]+/[^[:space:]/]+' | /usr/bin/head -1`

    // The pipeline's status is head's, so a socket that is not found still resolves, with
    // nothing on stdout.
    return hs.task.runAsync("/bin/sh", ["-c", command]).then(
        (result) => result.stdout,
        (error) => error.stdout || ""
    ).then((out) => {
        const found = out ? String(out).trim() : ""
        if (!found) {
            console.error("[hs_emacs-gt] could not find the Emacs server socket")
            return null
        }
        socketPath = found
        return found
    })
}

/**
 * Run emacsclient.
 *
 * When the socket cannot be found, it is looked for and the call retried once. Arguments
 * are passed as an argument list rather than through a shell, so elisp — which is full of
 * parentheses, quotes and backslashes — needs no quoting.
 *
 * @param {string[]} args Arguments for emacsclient.
 * @param {boolean} [retried] Set on the retry, so it happens only once.
 * @returns {Promise} Resolves to `{ok, stdout, stderr}`.
 */
function runClient(args, retried) {
    const argv = socketPath ? ["--socket-name=" + socketPath].concat(args) : args.slice()

    // Checked first because hs.task never settles the promise of a command that cannot be
    // started (an upstream fault, hammer2spoons-aaj), so a wrong config.emacsClient would
    // otherwise wait for good.
    if (!hs.fs.exists(config.emacsClient)) {
        return Promise.resolve({ ok: false, stdout: "", stderr: `${config.emacsClient} does not exist` })
    }

    // runAsync() resolves when emacsclient exits zero, and otherwise rejects with an Error
    // that holds the exit code and the output.
    return hs.task.runAsync(config.emacsClient, argv).then((result) => {
        return { ok: true, stdout: String(result.stdout || ""), stderr: "" }
    }, (error) => {
        const stderr = String(error.stderr || error.message || "")

        if (!retried && stderr.indexOf("can't find socket") !== -1) {
            socketPath = null
            return discoverSocket().then((path) => {
                if (path) return runClient(args, true)
                return { ok: false, stdout: "", stderr: stderr }
            })
        }
        return { ok: false, stdout: "", stderr: stderr }
    })
}

function reportFailure(stderr) {
    const detail = stderr ? String(stderr).trim() : "unknown"
    console.error(`[hs_emacs-gt] emacsclient failed: ${detail}`)
    if (config.alertOnFailure) message("emacsclient failed: " + detail)
}

/**
 * Run elisp in Emacs, without waiting for a result.
 *
 * @param {string} elisp The code to evaluate, as `(message "hello")`.
 * @param {object} [options] `{raise}` to bring Emacs forward first.
 * @returns {Promise} Resolves to whether emacsclient succeeded.
 */
function execute(elisp, options) {
    if (typeof elisp !== "string" || elisp === "") {
        console.error("[hs_emacs-gt] execute() needs elisp to run")
        return Promise.resolve(false)
    }

    // Raising is best effort: the code runs whether or not Emacs comes forward.
    if (options && options.raise) focus()

    return runClient(["-n", "-e", elisp]).then((result) => {
        if (!result.ok) reportFailure(result.stderr)
        return result.ok
    })
}

/**
 * Run elisp and return what it evaluated to.
 *
 * Unlike `execute`, this waits for Emacs to answer.
 *
 * @param {string} elisp The code to evaluate.
 * @returns {Promise} Resolves to the printed result, or to null on failure.
 */
function evaluate(elisp) {
    return runClient(["-e", elisp]).then((result) => {
        if (!result.ok) {
            reportFailure(result.stderr)
            return null
        }
        return result.stdout.trim()
    })
}

/** Run elisp with Emacs brought forward. */
function executeAndRaise(elisp) {
    return execute(elisp, { raise: true })
}

// MARK: - Forwarding keys to Emacs
//
// A chord bound here is sent on to Emacs rather than acted on: Emacs is brought forward
// and the same chord is typed into it. The binding is disabled while the key is sent, so
// it does not catch its own keystroke and recurse.

/**
 * Forward a chord to Emacs.
 *
 * @param {string[]} mods Modifiers, as `["cmd", "ctrl"]`.
 * @param {string} key The key, as "space".
 * @returns {string} An identifier for the binding, as "cmd+ctrl+space".
 */
function bindKey(mods, key) {
    const id = mods.concat([key]).join("+")

    if (forwardedKeys.has(id)) return id

    const send = () => {
        const hotkey = forwardedKeys.get(id)
        if (!hotkey) return

        // Disabled first, so typing the chord does not trigger this again.
        hotkey.disable()
        const restore = () => hotkey.enable()

        if (!isRunning()) {
            message("Emacs is not running")
            hs.eventtap.keyStroke(mods, key)
            restore()
            return
        }

        focus().then((frontmost) => {
            if (frontmost) hs.eventtap.keyStroke(mods, key)
            else message("Emacs could not be brought forward")
            restore()
        }).catch(() => restore())
    }

    const hotkey = hs.hotkey.bind(mods, key, send, null)
    if (!hotkey) {
        console.error(`[hs_emacs-gt] could not bind ${id}`)
        return id
    }

    forwardedKeys.set(id, hotkey)
    return id
}

/**
 * Enable or disable one forwarded key.
 *
 * @param {string} id The identifier `bindKey` returned.
 * @param {boolean} [enable] Omit to toggle.
 * @returns {boolean} Whether it is now enabled.
 */
function toggleKey(id, enable) {
    const hotkey = forwardedKeys.get(id)
    if (!hotkey) {
        message("No forwarded key: " + id)
        return false
    }

    const wanted = enable === undefined ? !hotkey.isEnabled() : Boolean(enable)
    if (wanted) hotkey.enable()
    else hotkey.disable()

    message(id + (wanted ? " goes to Emacs" : " does not go to Emacs"))
    return wanted
}

/** Enable or disable every forwarded key. */
function toggleAllKeys(enable) {
    const wanted = enable === undefined
        ? !Array.from(forwardedKeys.values()).some((h) => h.isEnabled())
        : Boolean(enable)

    for (const hotkey of forwardedKeys.values()) {
        if (wanted) hotkey.enable()
        else hotkey.disable()
    }

    message(wanted ? "Keys go to Emacs" : "Keys do not go to Emacs")
    return wanted
}

/** Every forwarded key, as `{id, enabled}`. */
function keys() {
    return Array.from(forwardedKeys.entries()).map(([id, hotkey]) => ({
        id: id,
        enabled: hotkey.isEnabled()
    }))
}

/** Release every forwarded key. */
function unbindAll() {
    for (const hotkey of forwardedKeys.values()) hotkey.destroy()
    forwardedKeys.clear()
    return module.exports
}

// MARK: - Editing a text field in Emacs
//
// Take the text of whatever field is focused, hand it to Emacs to edit, and paste the
// result back when Emacs is done. Emacs closes the loop by calling endEditing() through
// the Hammerspoon command line; see hammerspoon.el.

/**
 * The window with this identifier, or null.
 *
 * Asks hs_windowfilter-gt first, which holds every window in memory. Otherwise
 * hs.window.forID() asks the window server which application owns the window, and asks only
 * that application.
 */
function windowById(id) {
    const wanted = Number(id)

    const tracker = hs.spoons ? hs.spoons["hs_windowfilter-gt"] : null
    if (tracker) {
        const found = tracker.default.records().find((record) => record.state.id === wanted)
        if (found) return found.window
    }
    return hs.window.forID(wanted)
}

/**
 * A window's geometry and identity, for Emacs to read.
 *
 * @param {number} id The window's identifier.
 * @returns {string} `x||y||w||h||application||title`.
 */
function windowInfo(id) {
    const window = windowById(id)
    if (!window) return "0||0||0||0||unknown||unknown"

    const frame = window.frame
    const application = window.application ? window.application.name : "unknown"
    return [
        Math.floor(frame.x), Math.floor(frame.y),
        Math.floor(frame.w), Math.floor(frame.h),
        application, window.title
    ].join("||")
}

/**
 * The text of the focused element, through accessibility.
 *
 * @param {boolean} everything True for the whole field, false for the selection.
 * @returns {string} The text, or null when the element does not expose it.
 */
function readFocusedText(everything) {
    let element
    try {
        element = hs.ax.focusedElement()
    } catch (e) {
        return null
    }
    if (!element) return null

    let text
    try {
        text = element.attributeValue(everything ? "AXValue" : "AXSelectedText")
    } catch (e) {
        return null
    }

    // An empty string counts as a miss. A terminal such as kitty exposes an AXTextArea
    // whose AXValue is always empty, because its content is drawn rather than held in a
    // text element; falling through to the keystrokes gives an honest answer there. The
    // cost is that editing a genuinely empty field also takes the slow path.
    if (typeof text !== "string" || text === "") return null
    return text
}

/**
 * Put the text to be edited on the pasteboard.
 *
 * Accessibility first; failing that, the sentinel is placed on the pasteboard and the
 * copy keystrokes are sent. If the pasteboard has not changed afterwards, the application
 * ignored them and the sentinel is what Emacs will show — which is the point of it.
 *
 * @param {boolean} everything True for the whole field, false for the selection.
 * @returns {Promise} Resolves when the pasteboard is ready.
 */
function prepareClipboard(everything) {
    const text = readFocusedText(everything)
    if (text !== null) {
        hs.pasteboard.writeString(text)
        return Promise.resolve(true)
    }

    hs.pasteboard.writeString(config.editing.captureFailureSentinel)
    const before = hs.pasteboard.changeCount

    if (everything) {
        hs.eventtap.keyStroke(["cmd"], "a")
        hs.eventtap.keyStroke(["cmd"], "c")
    } else {
        hs.eventtap.keyStroke(["cmd"], "x")
    }

    return new Promise((resolve) => {
        later(config.editing.captureDelay, () => {
            if (hs.pasteboard.changeCount === before) {
                const chord = everything ? "cmd-a and cmd-c" : "cmd-x"
                message(`Could not read the text: this application ignores ${chord}`)
                resolve(false)
                return
            }
            resolve(true)
        })
    })
}

/**
 * Edit the focused text field in Emacs.
 *
 * @param {boolean} [everything] True for the whole field, false for the selection.
 * @returns {Promise} Resolves to whether editing began.
 */
function beginEditing(everything) {
    const window = hs.window.focusedWindow()
    if (!window) {
        message("Nothing is focused")
        return Promise.resolve(false)
    }
    if (window.application && window.application.bundleID === config.bundleID) {
        message("Already in Emacs")
        return Promise.resolve(false)
    }
    if (!isRunning()) {
        message("Emacs is not running")
        return Promise.resolve(false)
    }

    const application = window.application ? window.application.name : "unknown"
    const title = window.title || ""

    // Written to a file rather than answered over IPC: Emacs reads it while Hammerspoon
    // is still busy handing over, and a file needs no round trip.
    const info = [window.id, windowInfo(window.id)].join("||")
    if (!hs.fs.write(config.editing.infoFile, info)) {
        console.error(`[hs_emacs-gt] could not write ${config.editing.infoFile}`)
    }

    return prepareClipboard(everything).then(() => {
        if (config.editing.notify) {
            hs.notify.create({
                title: application,
                subTitle: "Editing in Emacs",
                informativeText: "«" + title + "»"
            }).send()
        }
        execute(config.editing.openEditor)
        focus()
        return true
    })
}

/**
 * Paste what Emacs sends back into the window editing began in.
 *
 * Called by Emacs through the Hammerspoon command line once the editing buffer is
 * finished. The text arrives on the pasteboard, put there by Emacs.
 *
 * @param {number} id The window identifier `beginEditing` recorded.
 * @param {boolean} [everything] True when the whole field is being replaced.
 * @returns {Promise} Resolves to whether the text was pasted.
 */
function endEditing(id, everything) {
    const window = windowById(id)
    if (!window) {
        message("The window being edited has gone")
        return Promise.resolve(false)
    }

    // window.focus() brings the application forward with this window raised, and nothing
    // else of the application's. The delay before typing is still needed: the keystrokes go
    // to whatever is frontmost when they are sent, and the activation is not instant.
    return new Promise((resolve) => {
        window.focus()
        later(config.editing.focusDelay, () => {
            if (everything) hs.eventtap.keyStroke(["cmd"], "a")
            hs.eventtap.keyStroke(["cmd"], "v")
            resolve(true)
        })
    })
}

/** Edit the selection in the focused field. */
function editSelection() {
    return beginEditing(false)
}

/** Edit the whole content of the focused field. */
function editAll() {
    return beginEditing(true)
}

// MARK: - Saying something
//
// hs.ui windows take their frame when they are created, so the window is rebuilt at each
// message rather than reused, which is also what lets it follow the primary screen.

// Canvas colours are {red, green, blue, alpha} components in 0..1.
function canvasColor(value) {
    const text = String(value || "#000000").replace("#", "")
    const hex = text.length === 3 ? text.split("").map((c) => c + c).join("") : text
    const component = (at) => parseInt(hex.slice(at, at + 2), 16) / 255
    return {
        red: component(0),
        green: component(2),
        blue: component(4),
        alpha: hex.length >= 8 ? component(6) : 1
    }
}

// The screen the user is on: the one holding the focused window, as the other Spoons do
// it. Not hs.screen.primary(), which is the display carrying the menu bar.
function currentScreen() {
    const focused = hs.window.focusedWindow()
    if (focused && focused.screen) return focused.screen
    return hs.screen.main() || hs.screen.primary()
}

/** Hide the on-screen message, if one is displayed. */
function messageHide() {
    if (messageTimer) {
        messageTimer.stop()
        messageTimer = null
    }
    if (messageWindow) {
        messageWindow.destroy()
        messageWindow = null
    }
    return module.exports
}

/**
 * Show a message on screen for a few seconds.
 *
 * @param {string} text What to show.
 * @param {number} [duration] Seconds. Defaults to `config.message.duration`.
 * @param {object} [options] Settings for this message only, overriding the same fields of
 *        `config.message`, as in `{ textColor: "#FF0000", textSize: 44 }`.
 */
function message(text, duration, options) {
    messageHide()

    const settings = Object.assign({}, config.message, options || {})
    const screen = currentScreen()
    const reference = hs.screen.primary() || screen
    if (!screen || !reference) return module.exports

    const area = screen.fullFrame

    // Upper left, as the Hammerspoon 1 canvas was. A canvas is placed in screen coordinates,
    // as hs.screen is.
    const left = area.x + (area.w - settings.width) / 8
    const top = area.y + (area.h - settings.height) / 4

    messageWindow = hs.canvas.create({
        x: left,
        y: top,
        w: settings.width,
        h: settings.height
    })
        .level(settings.level)
        // Without this the window would swallow every click in the upper left of the
        // screen for as long as it is displayed.
        .ignoreMouseEvents(true)
        .behaviorList(["canJoinAllSpaces", "stationary"])

    messageWindow.appendElements([
        {
            type: "rectangle",
            action: "fill",
            fillColor: canvasColor(settings.background),
            frame: { x: 0, y: 0, w: settings.width, h: settings.height }
        },
        {
            type: "text",
            text: String(text),
            textFont: settings.font || undefined,
            textSize: settings.textSize,
            textColor: canvasColor(settings.textColor),
            textAlignment: "center",
            textLineBreak: "wordWrap",
            frame: { x: 6, y: 6, w: settings.width - 12, h: settings.height - 12 }
        }
    ])

    messageWindow.show()

    messageTimer = hs.timer.doAfter(
        duration === undefined || duration === null ? settings.duration : duration,
        () => {
            messageTimer = null
            messageHide()
        }
    )
    return module.exports
}

/** Show a message in the menu bar until it is cleared. */
function setStatus(text) {
    if (!menubarItem) return module.exports
    menubarItem.title = config.menubar.iconMessage + " " + text
    return module.exports
}

/** Return the menu bar to its resting state. */
function clearStatus() {
    if (!menubarItem) return module.exports
    menubarItem.title = config.menubar.iconEmpty
    return module.exports
}

function windowAlertRemove(alert) {
    alert.timer.stop()
    alert.canvas.destroy()
    windowAlerts.delete(alert)
}

/**
 * Show text across the middle of the focused window for a few seconds.
 *
 * When no window has focus, the text is shown as an ordinary alert instead.
 *
 * @param {string} text What to show.
 * @param {number} [duration] Seconds. Defaults to `config.windowAlert.duration`.
 * @param {object} [options] Settings for this alert only, overriding the same fields of
 *        `config.windowAlert`, as in `{ textColor: "#FF0000" }`.
 */
function windowAlert(text, duration, options) {
    const settings = Object.assign({}, config.windowAlert, options || {})
    const seconds = duration === undefined || duration === null ? settings.duration : duration
    const window = hs.window.focusedWindow()
    if (!window || !hs.screen.primary()) {
        hs.ui.alert(String(text)).duration(seconds).show()
        return module.exports
    }

    // Clicks pass through to the window beneath, since this alert removes itself.
    const canvas = alertBand(window.frame, String(text), settings).ignoreMouseEvents(true)
    canvas.show()

    const alert = { canvas: canvas, timer: null }
    alert.timer = hs.timer.doAfter(seconds, () => windowAlertRemove(alert))
    windowAlerts.add(alert)
    return module.exports
}

/**
 * A canvas holding a band of text across the middle of `frame`, as wide as `frame`, ready
 * to be shown. windowAlert() and dialogAlert() both draw with it.
 *
 * @param {object} frame The area to centre on, in screen coordinates, as a window frame.
 * @param {string} text What to show.
 * @param {object} settings textSize, textColor, background, cornerRadius and level, and
 *        optionally hint, hintSize and hintColor for a smaller line beneath the text.
 */
function alertBand(frame, text, settings) {
    const hintHeight = settings.hint ? settings.hintSize + 12 : 0
    const height = settings.textSize + 40 + hintHeight
    const top = frame.y + (frame.h - height) / 2

    // A canvas is placed in screen coordinates, as a window frame is.
    const canvas = hs.canvas.create({
        x: frame.x,
        y: top,
        w: frame.w,
        h: height
    })
        .level(settings.level)
        .behaviorList(["canJoinAllSpaces", "stationary"])

    const elements = [
        {
            type: "rectangle",
            action: "fill",
            fillColor: canvasColor(settings.background),
            roundedRectRadii: settings.cornerRadius,
            frame: { x: 0, y: 0, w: frame.w, h: height }
        },
        {
            type: "text",
            text: text,
            textSize: settings.textSize,
            textColor: canvasColor(settings.textColor),
            textAlignment: "center",
            frame: { x: 0, y: 18, w: frame.w, h: settings.textSize + 20 }
        }
    ]
    if (settings.hint) {
        elements.push({
            type: "text",
            text: settings.hint,
            textSize: settings.hintSize,
            textColor: canvasColor(settings.hintColor),
            textAlignment: "center",
            frame: { x: 0, y: height - hintHeight - 6, w: frame.w, h: hintHeight }
        })
    }
    canvas.appendElements(elements)
    return canvas
}

/**
 * Remove every window alert still on screen, for when one has been left behind.
 *
 * @returns {number} How many were removed.
 */
function windowAlertHide() {
    const count = windowAlerts.size
    for (const alert of Array.from(windowAlerts)) windowAlertRemove(alert)
    return count
}

/**
 * Show text across the middle of the focused window until it is clicked.
 *
 * Drawn as windowAlert() is, with `config.dialogAlert.hint` beneath the text, but it does
 * not go away by itself. A left click anywhere on it removes it. When no window has focus,
 * it is centred on the primary display instead.
 *
 * @param {string} text What to show.
 * @param {object} [options] Settings for this alert only, overriding the same fields of
 *        `config.dialogAlert`, as in `{ textColor: "#FF0000" }`.
 */
function dialogAlert(text, options) {
    const settings = Object.assign({}, config.dialogAlert, options || {})
    const primary = hs.screen.primary()
    if (!primary) return module.exports

    const window = hs.window.focusedWindow()
    const frame = window ? window.frame : primary.fullFrame

    const canvas = alertBand(frame, String(text), settings)
        // So that clicking it does not bring Hammerspoon 2 to the front.
        .clickActivating(false)
        .canvasMouseEvents(true, false, false, false)
    const alert = { canvas: canvas }
    canvas.mouseCallback((which, message) => {
        if (message === "mouseDown") dialogAlertRemove(alert)
    })
    canvas.show()
    dialogAlerts.add(alert)
    return module.exports
}

function dialogAlertRemove(alert) {
    if (!dialogAlerts.has(alert)) return
    dialogAlerts.delete(alert)
    alert.canvas.destroy()
}

/**
 * Remove every dialog alert still on screen without waiting for a click.
 *
 * @returns {number} How many were removed.
 */
function dialogAlertHide() {
    const count = dialogAlerts.size
    for (const alert of Array.from(dialogAlerts)) dialogAlertRemove(alert)
    return count
}

// MARK: - Unlock time
//
// The clock code in Emacs bounds "how long without a task" by how long the screen has been
// unlocked, so that time spent away from the computer is not counted.

// Each of these means someone is using the computer again. Which of them macOS sends
// depends on how it was locked or put to sleep, so all of them are counted.
const UNLOCK_EVENTS = [
    "screensDidUnlock",
    "screensaverDidStop",
    "sessionDidBecomeActive",
    "screensDidWake",
    "systemDidWake"
]

/**
 * Seconds since the screen was last unlocked, or since the Spoon was loaded when no
 * unlock has been seen.
 *
 * @returns {number}
 */
function unlockSeconds() {
    return Math.round((Date.now() - unlockTime) / 1000)
}

// MARK: - Lifecycle

function start() {
    if (config.menubar.enabled && !menubarItem) {
        menubarItem = hs.menubar.create(false)
        clearStatus()
    }
    for (const event of UNLOCK_EVENTS) {
        if (unlockListeners.has(event)) continue
        const listener = () => { unlockTime = Date.now() }
        unlockListeners.set(event, listener)
        hs.power.on(event, listener)
    }
    return module.exports
}

function stop() {
    unbindAll()
    messageHide()
    windowAlertHide()
    dialogAlertHide()

    for (const [event, listener] of unlockListeners) hs.power.off(event, listener)
    unlockListeners.clear()

    for (const timer of pendingTimers) timer.stop()
    pendingTimers.clear()

    if (menubarItem) {
        menubarItem.destroy()
        menubarItem = null
    }
    return module.exports
}

module.exports = {
    config,
    // Reaching Emacs.
    isRunning,
    isFrontmost,
    focus,
    waitForFrontmost,
    // Running elisp.
    execute,
    executeAndRaise,
    evaluate,
    discoverSocket,
    // Editing a text field in Emacs.
    beginEditing,
    endEditing,
    editSelection,
    editAll,
    readFocusedText,
    prepareClipboard,
    windowById,
    windowInfo,
    // Forwarding keys.
    bindKey,
    toggleKey,
    toggleAllKeys,
    keys,
    unbindAll,
    // Saying something.
    message,
    messageHide,
    setStatus,
    clearStatus,
    windowAlert,
    windowAlertHide,
    dialogAlert,
    dialogAlertHide,
    // How long the screen has been unlocked.
    unlockSeconds,
    start,
    stop
}
