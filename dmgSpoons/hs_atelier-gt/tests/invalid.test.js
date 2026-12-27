// A layout file that cannot be read, and layouts with mistakes in them. Every case must be
// reported, and none may write the file. tests/spoon.js points config.layoutFile into the
// run's temporary directory. A test that showed a prompt would wait for it until its timeout,
// so a test that finishes shows that no prompt was opened.

/** A valid layout with one window, which a test then breaks. */
function layoutValid() {
    return {
        saved: "2026-12-27T00:00:00.000Z",
        displays: [{ name: "A", width: 1920, height: 1080, x: 0, y: 0 }],
        windows: [{ app: "Example", bundleID: "com.example", title: "^a$", display: 0, frame: { x: 0, y: 0, w: 400, h: 300 } }]
    }
}

function fileSet(t, text) {
    for (const path of [t.spoon.config.layoutFile, `${t.spoon.config.layoutFile}.bak`]) {
        if (hs.fs.exists(path)) hs.fs.deletePath(path)
    }
    if (text !== null) hs.fs.write(t.spoon.config.layoutFile, text, false)
}

function fileSetLayouts(t, layouts) {
    fileSet(t, JSON.stringify({ version: 1, layouts: layouts }, null, 2))
}

/** The problems layoutProblems() finds after change() is applied to a valid layout. */
function problemsAfter(t, change) {
    const layout = layoutValid()
    change(layout)
    return t.spoon.layoutProblems(layout)
}

module.exports = [
    {
        name: "a valid layout has no problems",
        run: (t) => {
            t.assert.equal(JSON.stringify(t.spoon.layoutProblems(layoutValid())), "[]")
        }
    },
    {
        name: "each kind of mistake in a layout is found and named",
        run: (t) => {
            const cases = [
                [(l) => { l.windows[0].display = 5 }, "display 5 does not exist"],
                [(l) => { delete l.windows[0].frame }, '"frame" needs numbers'],
                [(l) => { l.windows[0].frame.w = 0 }, '"frame" needs numbers'],
                [(l) => { l.windows[0].frame.x = "10" }, '"frame" needs numbers'],
                [(l) => { delete l.windows[0].bundleID }, '"bundleID" is not a string'],
                [(l) => { l.windows[0].title = 3 }, '"title" is not a string'],
                [(l) => { l.windows[0].focused = "yes" }, '"focused" is not true or false'],
                [(l) => { l.windows[0] = null }, "window 0 is not an object"],
                [(l) => { l.windows = {} }, '"windows" is not a list'],
                [(l) => { l.displays = [] }, '"displays" is not a list of at least one display'],
                [(l) => { l.displays[0].width = -1 }, 'display 0 needs numbers']
            ]
            for (const [change, expected] of cases) {
                const problems = problemsAfter(t, change)
                t.assert.ok(problems.some((p) => p.includes(expected)),
                    `expected a problem containing "${expected}", got ${JSON.stringify(problems)}`)
            }
            t.assert.equal(JSON.stringify(t.spoon.layoutProblems("text")), JSON.stringify(["is not an object"]))
        }
    },
    {
        name: "a save with a file that is not valid JSON is refused before the name prompt",
        run: async (t) => {
            fileSet(t, "{ broken")
            const alerts = t.alertsCapture()
            t.assert.equal(await t.spoon.layoutSave(), false)
            t.assert.equal(alerts.length, 1, "one alert")
            t.assert.ok(alerts[0].includes("not valid JSON"), alerts[0])
            t.assert.equal(hs.fs.read(t.spoon.config.layoutFile), "{ broken", "the file is unchanged")
        }
    },
    {
        name: "a restore with a file that is not valid JSON shows one alert and no chooser",
        run: async (t) => {
            fileSet(t, "{ broken")
            const alerts = t.alertsCapture()
            t.assert.equal(await t.spoon.layoutRestore(), null)
            t.assert.equal(alerts.length, 1, `one alert, got ${JSON.stringify(alerts)}`)
            t.assert.ok(alerts[0].includes("not valid JSON"), alerts[0])
        }
    },
    {
        name: "a file without a layouts object, or of a newer version, is refused",
        run: async (t) => {
            const alerts = t.alertsCapture()
            fileSet(t, '{"layouts": []}')
            t.assert.equal(await t.spoon.layoutRestore(), null)
            t.assert.ok(alerts[alerts.length - 1].includes('no "layouts" object'), alerts[alerts.length - 1])
            fileSet(t, '{"version": 99, "layouts": {}}')
            t.assert.equal(await t.spoon.layoutSave("x"), false)
            t.assert.ok(alerts[alerts.length - 1].includes("version 99"), alerts[alerts.length - 1])
            t.assert.equal(hs.fs.read(t.spoon.config.layoutFile), '{"version": 99, "layouts": {}}', "the file is unchanged")
        }
    },
    {
        name: "an invalid layout is not restored, and the reason names the window",
        run: async (t) => {
            const broken = layoutValid()
            broken.windows[0].display = 5
            fileSetLayouts(t, { broken: broken })
            const alerts = t.alertsCapture()
            t.assert.equal(await t.spoon.layoutRestore("broken"), null)
            t.assert.equal(alerts.length, 1, "one alert")
            t.assert.ok(alerts[0].includes('layout "broken" is invalid') && alerts[0].includes("display 5 does not exist"), alerts[0])
        }
    },
    {
        name: "with no layouts, a restore says so once and opens no chooser",
        run: async (t) => {
            fileSet(t, null)
            const alerts = t.alertsCapture()
            t.assert.equal(await t.spoon.layoutRestore(), null)
            t.assert.equal(alerts.length, 1, "one alert")
            t.assert.ok(alerts[0].includes("no layouts saved"), alerts[0])
        }
    },
    {
        name: "with no layout for these displays, a restore says how many are for others",
        run: async (t) => {
            const other = layoutValid()
            other.displays[0].width = 12345
            fileSetLayouts(t, { other: other })
            const alerts = t.alertsCapture()
            t.assert.equal(await t.spoon.layoutRestore(), null)
            t.assert.equal(alerts.length, 1, "one alert")
            t.assert.ok(alerts[0].includes("1 saved for other displays"), alerts[0])
        }
    },
    {
        name: "updating an invalid layout repairs it and says the titles were not kept",
        run: async (t) => {
            const broken = layoutValid()
            delete broken.windows[0].frame
            fileSetLayouts(t, { broken: broken })
            const alerts = t.alertsCapture()
            t.assert.equal(await t.spoon.layoutUpdate("broken"), true)
            t.assert.ok(alerts[0].includes("the old layout was invalid"), alerts[0])
            const layout = JSON.parse(hs.fs.read(t.spoon.config.layoutFile)).layouts.broken
            t.assert.equal(JSON.stringify(t.spoon.layoutProblems(layout)), "[]", "the layout is valid now")
        }
    },
    {
        name: "saving keeps the other layouts, including an invalid one, unchanged",
        run: async (t) => {
            const broken = layoutValid()
            broken.windows[0].display = 5
            fileSetLayouts(t, { broken: broken })
            t.alertsCapture()
            t.assert.equal(await t.spoon.layoutSave("new"), true)
            const layouts = JSON.parse(hs.fs.read(t.spoon.config.layoutFile)).layouts
            t.assert.equal(JSON.stringify(layouts.broken), JSON.stringify(broken))
        }
    }
]
