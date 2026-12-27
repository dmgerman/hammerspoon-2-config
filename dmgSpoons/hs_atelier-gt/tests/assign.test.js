// The three passes of slotsAssign(), with stand-in windows. No window is opened or moved.

const APP = "com.example.app"
const OTHER = "com.example.other"

// One display of 1000 by 800 at the origin, as displaysMatch() would return it.
const SCREENS = [{ fullFrame: { x: 0, y: 0, w: 1000, h: 800 } }]

let nextID = 1

/** A stand-in for an HSWindow, with what slotsAssign() reads. */
function win(title, x, y, bundleID) {
    return {
        id: nextID++,
        title: title,
        frame: { x: x, y: y, w: 400, h: 300 },
        application: { bundleID: bundleID || APP, name: "Example" }
    }
}

/** A slot at x, y with the given title regular expression. */
function slot(title, x, y, bundleID) {
    return { app: "Example", bundleID: bundleID || APP, title: title, display: 0, frame: { x: x, y: y, w: 400, h: 300 } }
}

/** The window assigned to each slot, as `title/how`, or null. */
function summary(spoon, slots, windows, screens) {
    const { assigned } = spoon.slotsAssign(slots, windows, screens === undefined ? SCREENS : screens)
    return slots.map((s, i) => assigned.has(i) ? `${assigned.get(i).win.title}/${assigned.get(i).how}` : null)
}

module.exports = [
    {
        name: "the title pass comes before the position pass",
        run: (t) => {
            // Each window is at the other's slot, and its title matches its own slot.
            const result = summary(t.spoon,
                [slot("^a$", 0, 0), slot("^b$", 500, 0)],
                [win("b", 0, 0), win("a", 500, 0)])
            t.assert.equal(JSON.stringify(result), JSON.stringify(["a/title", "b/title"]))
        }
    },
    {
        name: "a window in its slot keeps it when both titles have changed",
        run: (t) => {
            // The front window was moved; the back window is still in slot a. Without the
            // position pass, the front window would take slot a and the two would swap.
            const result = summary(t.spoon,
                [slot("^a$", 0, 0), slot("^b$", 500, 0)],
                [win("moved", 100, 400), win("still", 0, 0)])
            t.assert.equal(JSON.stringify(result), JSON.stringify(["still/position", "moved/recent"]))
        }
    },
    {
        name: "the most recent pass assigns windows front to back",
        run: (t) => {
            const result = summary(t.spoon,
                [slot("^a$", 0, 0), slot("^b$", 500, 0)],
                [win("front", 300, 450), win("back", 200, 450)])
            t.assert.equal(JSON.stringify(result), JSON.stringify(["front/recent", "back/recent"]))
        }
    },
    {
        name: "a window of another application never takes a slot",
        run: (t) => {
            const result = summary(t.spoon,
                [slot("^a$", 0, 0)],
                [win("a", 0, 0, OTHER)])
            t.assert.equal(JSON.stringify(result), JSON.stringify([null]))
        }
    },
    {
        name: "an application's windows beyond its slots are not assigned",
        run: (t) => {
            const windows = [win("x", 0, 0), win("y", 100, 100), win("z", 200, 200)]
            const { assigned } = t.spoon.slotsAssign([slot("^nothing$", 600, 400)], windows, SCREENS)
            t.assert.equal(assigned.size, 1)
            t.assert.equal(assigned.get(0).win.title, "x")
        }
    },
    {
        name: "an invalid regular expression is reported, and the slot is still filled",
        run: (t) => {
            const slots = [slot("(", 0, 0)]
            const { assigned, invalid } = t.spoon.slotsAssign(slots, [win("(", 0, 0)], SCREENS)
            t.assert.equal(invalid.length, 1)
            t.assert.equal(assigned.get(0).how, "position")
        }
    },
    {
        name: "the position pass is skipped when the displays do not match",
        run: (t) => {
            const result = summary(t.spoon,
                [slot("^a$", 0, 0), slot("^b$", 500, 0)],
                [win("front", 500, 0), win("back", 0, 0)], null)
            t.assert.equal(JSON.stringify(result), JSON.stringify(["front/recent", "back/recent"]))
        }
    },
    {
        name: "the position pass accepts a window within the tolerance and no further",
        run: (t) => {
            const tolerance = t.spoon.config.positionTolerance
            const near = summary(t.spoon, [slot("^a$", 0, 0)], [win("x", tolerance, 0), win("y", 500, 400)])
            t.assert.equal(near[0], "x/position")
            const far = summary(t.spoon, [slot("^a$", 0, 0)], [win("y", 500, 400), win("x", tolerance + 1, 0)])
            t.assert.equal(far[0], "y/recent", "beyond the tolerance, the front window takes the slot")
        }
    },
    {
        name: "a title is escaped so that its regular expression matches only that title",
        run: (t) => {
            const title = "a.b*c (1) [x] $5 ^ \\ | ? + {2} — ~/file.org"
            const regex = new RegExp(t.spoon.titleToRegex(title))
            t.assert.ok(regex.test(title), "matches the title")
            t.assert.ok(!regex.test(title.replace(".", "X")), "a dot is not a wildcard")
            t.assert.ok(!regex.test(`${title} more`), "anchored at the end")
            t.assert.ok(!regex.test(`more ${title}`), "anchored at the start")
            t.assert.ok(new RegExp(t.spoon.titleToRegex("")).test(""), "an empty title")
        }
    }
]
