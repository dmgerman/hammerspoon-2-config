// What hs_atelier-gt's tests need of the copy under test, before it starts. The shared harness
// calls setup() with the copy and the run's temporary directory.

module.exports = {
    setup(spoon, dir) {
        // The copy reads and writes its layouts here, never in the user's layout file.
        spoon.config.layoutFile = `${dir}/atelier.json`
        // Only the test windows, which belong to osascript processes, are saved or moved, so a
        // restore never moves the user's windows.
        spoon.config.appsIncluded = ["osascript"]
        // Restoring the stacking order focuses every window, which the frame tests do not need.
        spoon.config.stackingRestore = false
    }
}
