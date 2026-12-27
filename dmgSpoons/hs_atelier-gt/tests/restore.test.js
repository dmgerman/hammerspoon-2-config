// Saving and restoring real windows. Each test opens test windows, saves them, changes their
// frames or titles, restores the layout, and compares each window's frame with its slot.
// tests/spoon.js limits save and restore to the test windows.

/** Three distinct frames inside the usable frame of a window's screen. */
function framesFor(t, window) {
    const s = t.screenFrame(window)
    return [0, 1, 2].map((i) => ({ x: s.x + 40 + i * 260, y: s.y + 40 + i * 30, w: 240, h: 200 }))
}

/** Frames elsewhere on the same screen, none within the tolerance of framesFor(). */
function framesMoved(t, window) {
    const s = t.screenFrame(window)
    return [0, 1, 2].map((i) => ({ x: s.x + 60 + i * 260, y: s.y + 400, w: 300, h: 180 }))
}

/** Delete the layout file, so that saving "test" again does not ask to replace it. */
function fileReset(t) {
    if (hs.fs.exists(t.spoon.config.layoutFile)) hs.fs.deletePath(t.spoon.config.layoutFile)
}

/** Open count windows at framesFor(), save them as "test", and return them with their frames. */
async function windowsSaved(t, count) {
    fileReset(t)
    const windows = await t.windowsOpen(count)
    const frames = framesFor(t, windows[0]).slice(0, count)
    for (let i = 0; i < count; i++) await t.frameSet(windows[i], frames[i])
    t.assert.ok(await t.spoon.layoutSave("test"), "the layout is saved")
    return { windows, frames }
}

module.exports = [
    {
        name: "windows whose titles and positions changed are restored by the most recent pass",
        timeout: 30,
        run: async (t) => {
            const { windows, frames } = await windowsSaved(t, 3)
            const moved = framesMoved(t, windows[0])
            for (let i = 0; i < 3; i++) await t.frameSet(windows[i], moved[i])
            await t.windowTitleSet(windows[0], `${t.titlePrefix}renamed 1`)
            await t.windowTitleSet(windows[1], `${t.titlePrefix}renamed 2`)

            const result = await t.spoon.layoutRestore("test")
            await t.wait(0.5)

            t.assert.equal(result.moved, 3, "moved")
            t.assert.equal(result.notMoved, 0, "did not move")
            t.assert.equal(result.notFound, 0, "not found")
            // The third window kept its title, so it is back in its own slot.
            t.assert.frameEqual(windows[2].frame, frames[2], "the window whose title matched")
            // The two renamed windows take slots 1 and 2, in some order.
            const pair = [windows[0].frame, windows[1].frame].map((f) => Math.round(f.x)).sort((a, b) => a - b)
            t.assert.equal(JSON.stringify(pair), JSON.stringify([frames[0].x, frames[1].x].sort((a, b) => a - b)),
                "the renamed windows fill the two other slots")
        }
    },
    {
        name: "windows in their slots stay when every title changed, and only the moved one moves",
        timeout: 30,
        run: async (t) => {
            const { windows, frames } = await windowsSaved(t, 3)
            for (let i = 0; i < 3; i++) await t.windowTitleSet(windows[i], `${t.titlePrefix}renamed ${i}`)
            await t.frameSet(windows[0], framesMoved(t, windows[0])[0])

            const result = await t.spoon.layoutRestore("test")
            await t.wait(0.5)

            t.assert.equal(result.moved, 1, "moved")
            t.assert.equal(result.inPlace, 2, "in place")
            for (let i = 0; i < 3; i++) t.assert.frameEqual(windows[i].frame, frames[i], `window ${i + 1}`)
        }
    },
    {
        name: "a window follows its title rather than its position",
        timeout: 30,
        run: async (t) => {
            const { windows, frames } = await windowsSaved(t, 2)
            const titles = windows.map((w) => w.title)
            await t.windowTitleSet(windows[0], titles[1])
            await t.windowTitleSet(windows[1], titles[0])

            const result = await t.spoon.layoutRestore("test")
            await t.wait(0.5)

            t.assert.equal(result.moved, 2, "moved")
            t.assert.frameEqual(windows[0].frame, frames[1], "window 1 is in slot 2")
            t.assert.frameEqual(windows[1].frame, frames[0], "window 2 is in slot 1")
        }
    },
    {
        name: "a window beyond the layout's slots is not moved",
        timeout: 30,
        run: async (t) => {
            const { windows, frames } = await windowsSaved(t, 2)
            const [extra] = await t.windowsOpen(1)
            const extraFrame = framesMoved(t, windows[0])[2]
            await t.frameSet(extra, extraFrame)
            await t.frameSet(windows[0], framesMoved(t, windows[0])[0])

            const result = await t.spoon.layoutRestore("test")
            await t.wait(0.5)

            t.assert.equal(result.moved, 1, "moved")
            t.assert.frameEqual(windows[0].frame, frames[0], "the saved window is back")
            t.assert.frameEqual(extra.frame, extraFrame, "the extra window stayed")
        }
    },
    {
        name: "a slot without a window is reported as not found",
        timeout: 30,
        run: async (t) => {
            const { windows } = await windowsSaved(t, 2)
            await t.windowClose(windows[1])
            const result = await t.spoon.layoutRestore("test")
            t.assert.equal(result.notFound, 1, "not found")
            t.assert.equal(result.inPlace, 1, "in place")
        }
    },
    {
        name: "the focused window passed to a save is recorded",
        timeout: 30,
        run: async (t) => {
            fileReset(t)
            const windows = await t.windowsOpen(2)
            t.assert.ok(await t.spoon.layoutSave("test", windows[1]), "the layout is saved")
            const layout = JSON.parse(hs.fs.read(t.spoon.config.layoutFile)).layouts.test
            const focused = layout.windows.filter((w) => w.focused)
            t.assert.equal(focused.length, 1, "one focused slot")
            t.assert.equal(focused[0].title, t.spoon.titleToRegex(windows[1].title))
        }
    }
]
