// paragraphsFormat() and the functions it uses, run by node without Hammerspoon.
//
// The Spoon's init.js needs Hammerspoon to load, so the functions are taken out of its
// source by name and evaluated on their own. They use nothing outside themselves but the
// SENTENCE_ constants.

const assert = require("node:assert")
const path = require("node:path")
const src = require("node:fs").readFileSync(path.join(__dirname, "..", "..", "init.js"), "utf8")

function functionSource(name) {
    const start = src.indexOf(`function ${name}(`)
    assert.notStrictEqual(start, -1, `${name} not found in init.js`)
    let depth = 0
    for (let i = src.indexOf("{", start); i < src.length; i++) {
        if (src[i] === "{") depth += 1
        if (src[i] === "}" && --depth === 0) return src.slice(start, i + 1)
    }
    throw new Error(`${name} has no end`)
}

const paragraphsFormat = new Function(
    src.match(/^const SENTENCE_[A-Z_]+ = .*$/gm).join("\n") + "\n" +
    ["paragraphsFormat", "textJoin", "sentencesSplit"].map(functionSource).join("\n") +
    "\nreturn paragraphsFormat")()

const seg = (start, end, text) => ({start, end, text})
const cases = [
    ["two sentences in two segments",
        [seg(1.28, 3.22, "And then I want to have a second chunk."),
         seg(3.22, 10.05, "But it would be nice to see what I'm saying.")],
        "And then I want to have a second chunk.\nBut it would be nice to see what I'm saying."],
    ["a sentence across segments, then a pause",
        [seg(0, 2, "It was a long"), seg(2, 4, "day. We went home."), seg(6.5, 8, "Next morning, rain.")],
        "It was a long day.\nWe went home.\n\nNext morning, rain."],
    ["a pause just short of the setting",
        [seg(0, 2, "One."), seg(3.9, 5, "Two.")],
        "One.\nTwo."],
    ["an unfinished sentence ends with its paragraph",
        [seg(0, 2, "It costs 3.5 dollars. Really"), seg(2.5, 3, "cheap"), seg(6, 7, "Yes.")],
        "It costs 3.5 dollars.\nReally cheap\n\nYes."],
    ["quotes, and a lowercase word after an exclamation",
        [seg(0, 2, 'He said "stop!" and left. Why?'), seg(2, 3, "Nobody knows...")],
        'He said "stop!" and left.\nWhy?\nNobody knows...'],
    ["an abbreviation before a lowercase word",
        [seg(0, 2, "Bring fruit, e.g. apples. Then go.")],
        "Bring fruit, e.g. apples.\nThen go."],
    ["Japanese, joined without spaces",
        [seg(0, 2, "今日は晴れです。明日は"), seg(2, 3, "雨でしょう。"), seg(6, 7, "はい。")],
        "今日は晴れです。\n明日は雨でしょう。\n\nはい。"],
    ["nothing", [], ""],
]

let failed = 0
cases.forEach(([name, segments, expected], i) => {
    try {
        assert.strictEqual(paragraphsFormat(segments, 2.0), expected)
        console.log(`ok ${i + 1} - ${name}`)
    } catch (e) {
        failed += 1
        console.log(`not ok ${i + 1} - ${name}\n#   ${e.message.split("\n").join("\n#   ")}`)
    }
})
console.log(`1..${cases.length}`)
process.exit(failed ? 1 : 0)
