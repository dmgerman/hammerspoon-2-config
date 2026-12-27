// The layout file: reading a missing file, refusing a file that is not valid JSON, the backup.
// tests/spoon.js points config.layoutFile into the run's temporary directory, and limits the
// windows saved to the test windows, so these tests save layouts with no windows.

function fileReset(t) {
    for (const path of [t.spoon.config.layoutFile, `${t.spoon.config.layoutFile}.bak`]) {
        if (hs.fs.exists(path)) hs.fs.deletePath(path)
    }
}

module.exports = [
    {
        name: "a missing file has no layouts",
        run: (t) => {
            fileReset(t)
            t.assert.equal(JSON.stringify(t.spoon.layoutNames()), "[]")
        }
    },
    {
        name: "a save writes indented JSON, and the next save keeps the previous file",
        run: async (t) => {
            fileReset(t)
            t.assert.ok(await t.spoon.layoutSave("first"), "first save")
            const firstText = hs.fs.read(t.spoon.config.layoutFile)
            t.assert.ok(firstText.includes('\n  "layouts": {'), "indented by two spaces")
            t.assert.ok(await t.spoon.layoutSave("second"), "second save")
            t.assert.equal(hs.fs.read(`${t.spoon.config.layoutFile}.bak`), firstText, "the backup is the previous file")
            t.assert.equal(JSON.stringify(t.spoon.layoutNames()), JSON.stringify(["first", "second"]))
            t.assert.ok(!hs.fs.exists(`${t.spoon.config.layoutFile}.tmp`), "no temporary file is left")
        }
    },
    {
        name: "a file that is not valid JSON is not overwritten",
        run: async (t) => {
            fileReset(t)
            hs.fs.write(t.spoon.config.layoutFile, "{ broken", false)
            t.alertsCapture()
            t.assert.equal(await t.spoon.layoutSave("x"), false)
            t.assert.equal(hs.fs.read(t.spoon.config.layoutFile), "{ broken")
        }
    },
    {
        name: "a cancelled delete keeps the layout",
        run: async (t) => {
            fileReset(t)
            await t.spoon.layoutSave("kept")
            t.promptCancel()
            t.assert.equal(await t.spoon.layoutDelete("kept"), false)
            t.assert.equal(JSON.stringify(t.spoon.layoutNames()), JSON.stringify(["kept"]))
        }
    }
]
