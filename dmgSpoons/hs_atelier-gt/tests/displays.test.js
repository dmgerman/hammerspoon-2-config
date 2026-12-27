// displaysMatch(), with stand-in displays. The screen of a current display is its name here.

function display(width, height, x, y, name) {
    return { width, height, x, y, name, screen: name }
}

module.exports = [
    {
        name: "the same resolutions match, whatever the names",
        run: (t) => {
            const match = t.spoon.displaysMatch(
                [display(1920, 1080, 0, 0, "saved A"), display(800, 600, 1920, 0, "saved B")],
                [display(800, 600, -800, 0, "small"), display(1920, 1080, 0, 0, "large")])
            t.assert.equal(JSON.stringify(match.screens), JSON.stringify(["large", "small"]))
        }
    },
    {
        name: "a different number of displays does not match",
        run: (t) => {
            const match = t.spoon.displaysMatch([display(1920, 1080, 0, 0)],
                [display(1920, 1080, 0, 0, "A"), display(800, 600, 1920, 0, "B")])
            t.assert.ok(match.reason, "a reason is given")
            t.assert.ok(!match.screens, "no screens")
        }
    },
    {
        name: "a different resolution does not match",
        run: (t) => {
            const match = t.spoon.displaysMatch([display(1920, 1080, 0, 0), display(2560, 1440, 1920, 0)],
                [display(1920, 1080, 0, 0, "A"), display(1920, 1080, 1920, 0, "B")])
            t.assert.ok(match.reason, "a reason is given")
        }
    },
    {
        name: "displays of the same resolution are paired from left to right",
        run: (t) => {
            const match = t.spoon.displaysMatch(
                [display(1920, 1080, 1920, 0), display(1920, 1080, 0, 0)],
                [display(1920, 1080, -1920, 0, "left"), display(1920, 1080, 0, 0, "right")])
            t.assert.equal(JSON.stringify(match.screens), JSON.stringify(["right", "left"]))
        }
    }
]
