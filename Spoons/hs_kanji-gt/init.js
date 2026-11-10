// hs_kanji-gt — choose a kanji by its Heisig keyword, reading (in kana or romaji), stroke
// count or components, and type it into the window that had focus.
//
// A port of the Hammerspoon 1 hs_heisig Spoon, which was itself based on Adriano Di Luzio's
// Emojis.spoon.
//
//     const kanji = hs.spoons.load("hs_kanji-gt")
//     kanji.start()
//     hs.hotkey.bind(hyper, "k", () => kanji.chooserToggle(), null)
//
// The kanji are kept in a SQLite database, not in memory. start() builds the database from
// kanji-all.json the first time, and again whenever the JSON file is newer than the
// database. After that the JSON is not read. The chooser is given a function rather than an
// array, so each keystroke runs one query and the chooser holds only the rows it returned.
//
// Cost: the table has 1613 rows, and a search is a LIKE over one column of each row, which
// takes about a millisecond. That is cheap enough to run on every keystroke without an
// index. The chooser holds at most config.maxResults rows at a time.
//
// Four departures from the v1 Spoon:
//   * v1 loaded every kanji into the chooser at startup, and cached them as a Lua table
//     because decoding the JSON took several seconds.
//   * Every reading of a kanji is shown and searched, in kana and in romaji. v1 showed and
//     searched only the most common reading, and only in kana.
//   * A query of several words matches the kanji containing every word, in any order. v1
//     matched the query as a single substring.
//   * The subtext is one line, because the Hammerspoon 2 chooser shows only one. v1 put each
//     component on a line of its own.

const { DatabaseSync } = require("node:sqlite")

// MARK: - User-configurable settings

const config = {
    // The kanji data. The database is rebuilt from it when it is newer than the database.
    jsonPath: `${__dirname}/kanji-all.json`,
    // Where the database is kept. It is generated, so it does not belong in the Spoon.
    databasePath: `${hs.appinfo.configDir}/.cache/kanji.db`,
    // The most rows the chooser shows for one query.
    maxResults: 60,
    visibleRows: 12,
    textSize: 24,
    subTextSize: 15,
    // Applications that do not accept typed kanji. In these the kanji is pasted instead,
    // and the previous string on the pasteboard is put back afterwards.
    pasteBundleIDs: ["com.qvacua.VimR", "com.googlecode.iterm2", "com.apple.Safari"],
    // Seconds to wait after focus returns to the previous window before typing into it.
    insertDelay: 0.1,
    // Seconds to wait after pasting before the previous pasteboard string is put back. The
    // application reads the pasteboard when it handles ⌘V, which is after the keystroke is
    // sent, so restoring it at once would paste the old string.
    pasteRestoreDelay: 0.3
}

// MARK: - State

let db = null
let searchStatements = new Map()
let chooser = null
let previousWindow = null

// Raised whenever the columns change, so that an existing database is rebuilt.
const SCHEMA_VERSION = 3

// MARK: - The database

/** The modification time of a file in seconds, or null if it does not exist. */
function fileModified(path) {
    if (!hs.fs.exists(path)) return null
    const attributes = hs.fs.attributes(path)
    return attributes ? attributes.modificationDate : null
}

// "人:person<br>从:twopeople" becomes "人 person · 从 twopeople".
function componentsFormat(components) {
    if (!components) return ""
    return components.split("<br>")
        .map((component) => component.replace(":", " "))
        .join(" · ")
}

// MARK: - Romaji

// Hepburn romanization of hiragana, the spelling a dictionary uses: し is shi, ち is chi,
// つ is tsu, ふ is fu, and じ and ぢ are both ji. A long vowel is written as its kana are,
// so とう is tou, not tō, which is what can be typed.
const ROMAJI = {
    あ: "a", い: "i", う: "u", え: "e", お: "o",
    か: "ka", き: "ki", く: "ku", け: "ke", こ: "ko",
    が: "ga", ぎ: "gi", ぐ: "gu", げ: "ge", ご: "go",
    さ: "sa", し: "shi", す: "su", せ: "se", そ: "so",
    ざ: "za", じ: "ji", ず: "zu", ぜ: "ze", ぞ: "zo",
    た: "ta", ち: "chi", つ: "tsu", て: "te", と: "to",
    だ: "da", ぢ: "ji", づ: "zu", で: "de", ど: "do",
    な: "na", に: "ni", ぬ: "nu", ね: "ne", の: "no",
    は: "ha", ひ: "hi", ふ: "fu", へ: "he", ほ: "ho",
    ば: "ba", び: "bi", ぶ: "bu", べ: "be", ぼ: "bo",
    ぱ: "pa", ぴ: "pi", ぷ: "pu", ぺ: "pe", ぽ: "po",
    ま: "ma", み: "mi", む: "mu", め: "me", も: "mo",
    や: "ya", ゆ: "yu", よ: "yo",
    ら: "ra", り: "ri", る: "ru", れ: "re", ろ: "ro",
    わ: "wa", ゐ: "i", ゑ: "e", を: "o", ん: "n",
    ぁ: "a", ぃ: "i", ぅ: "u", ぇ: "e", ぉ: "o", ゔ: "vu"
}

// A kana followed by a small ゃ, ゅ or ょ is one syllable: きゃ is kya, しゃ is sha, ちゃ is cha.
const ROMAJI_SMALL_Y = { ゃ: "a", ゅ: "u", ょ: "o" }

/**
 * The Hepburn romaji for a reading in hiragana or katakana.
 *
 * @param {string} kana The reading.
 * @returns {string} The romaji. A character that is not kana is kept as it is.
 */
function romajiFromKana(kana) {
    // Katakana is hiragana moved up by 0x60, so it is moved down first.
    const hiragana = kana.replace(/[ァ-ヶ]/g,
        (character) => String.fromCharCode(character.charCodeAt(0) - 0x60))
    let romaji = ""
    let doubleNext = false
    for (let i = 0; i < hiragana.length; i++) {
        const character = hiragana[i]
        // A small っ doubles the consonant that follows it: きって is kitte, まっち is matchi.
        if (character === "っ") {
            doubleNext = true
            continue
        }
        // ー lengthens the vowel before it.
        if (character === "ー") {
            const vowel = romaji.match(/[aiueo]$/)
            if (vowel) romaji += vowel[0]
            continue
        }
        let syllable = ROMAJI[character]
        if (syllable === undefined) {
            romaji += character
            doubleNext = false
            continue
        }
        const small = ROMAJI_SMALL_Y[hiragana[i + 1]]
        if (small && syllable.endsWith("i") && syllable !== "i") {
            const stem = syllable.slice(0, -1)
            // shi, chi and ji drop their i: しゃ is sha, not shya.
            syllable = /(sh|ch|j)$/.test(stem) ? stem + small : stem + "y" + small
            i++
        }
        if (doubleNext) {
            syllable = (syllable.startsWith("ch") ? "t" : syllable[0]) + syllable
            doubleNext = false
        }
        romaji += syllable
    }
    return romaji
}

// MARK: - Building the database

// Every reading the data gives a kanji, the most common first and without repeats. The data
// keeps them in four places: the most common one, and the lists of on'yomi, kun'yomi and the
// readings of the kanji as a word by itself.
function readingsCollect(entry) {
    const readings = [entry.topreading, entry.toponyomi, entry.topkunyomi]
    for (const field of ["onyomi", "kunyomi", "itself"]) {
        for (const reading of entry[field] || []) readings.push(reading.rt)
    }
    return [...new Set(readings.filter((reading) => reading))]
}

/**
 * Build the database from config.jsonPath, replacing what it held.
 *
 * This is the only place the JSON is read, and it runs only when the database is missing,
 * older than the JSON, or from an older version of this Spoon.
 */
function databaseBuild() {
    if (!db) {
        console.error("[hs_kanji-gt] databaseBuild() before start()")
        return false
    }
    const started = Date.now()
    const body = hs.fs.read(config.jsonPath)
    if (!body) {
        console.error(`[hs_kanji-gt] cannot read ${config.jsonPath}`)
        return false
    }
    const kanjiList = JSON.parse(body)

    db.exec(`
        DROP TABLE IF EXISTS kanji;
        CREATE TABLE kanji (
            id         INTEGER PRIMARY KEY,
            kanji      TEXT NOT NULL,
            keyword    TEXT NOT NULL,
            reading    TEXT,
            readings   TEXT NOT NULL,
            strokes    INTEGER,
            components TEXT,
            meanings   TEXT,
            subText    TEXT NOT NULL,
            search     TEXT NOT NULL
        );
    `)
    const insert = db.prepare(`
        INSERT INTO kanji (id, kanji, keyword, reading, readings, strokes, components, meanings, subText, search)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `)

    // The statements prepared for searching name the table that is about to be replaced.
    searchStatements = new Map()
    db.exec("BEGIN")
    try {
        for (const entry of kanjiList) {
            const components = componentsFormat(entry.components)
            const strokes = entry.strokes ? parseInt(entry.strokes, 10) : null
            // Each reading is shown and searched both in kana and in romaji.
            const readings = readingsCollect(entry)
                .map((reading) => `${reading} ${romajiFromKana(reading)}`)
            // The text v1 showed and searched, "^keyword (reading) N strokes" and then the
            // components, except that it gave only the most common reading.
            let subText = `^${entry.keyword} (${readings.join(", ")})`
            if (strokes) subText += ` ${strokes} ${strokes === 1 ? "stroke" : "strokes"}`
            if (components) subText += ` · ${components}`
            // The meanings are searched as well, though not shown.
            const search = `${entry.kanji} ${subText} ${entry.henglish || ""}`.toLowerCase()
            // Space-separated with a space at each end, so that a whole reading can be
            // matched with LIKE '% sen %'.
            const readingWords = ` ${readings.join(" ")} `
            insert.run(entry.id, entry.kanji, entry.keyword, entry.topreading, readingWords, strokes,
                       components, entry.henglish || null, subText, search)
        }
        db.exec(`PRAGMA user_version = ${SCHEMA_VERSION}`)
        db.exec("COMMIT")
    } catch (err) {
        db.exec("ROLLBACK")
        console.error(`[hs_kanji-gt] building the database failed: ${err}`)
        return false
    }
    console.log(`[hs_kanji-gt] built ${config.databasePath} from ${kanjiList.length} kanji in ${Date.now() - started} ms`)
    return true
}

function databaseOutdated() {
    const version = db.prepare("PRAGMA user_version").get().user_version
    if (version !== SCHEMA_VERSION) return true
    const jsonModified = fileModified(config.jsonPath)
    const databaseModified = fileModified(config.databasePath)
    return jsonModified !== null && databaseModified !== null && jsonModified > databaseModified
}

function databaseOpen() {
    const dir = config.databasePath.replace(/\/[^/]*$/, "")
    if (dir && !hs.fs.exists(dir)) hs.fs.mkdir(dir)
    db = new DatabaseSync(config.databasePath)
    if (databaseOutdated() && !databaseBuild()) {
        db.close()
        db = null
        return false
    }
    return true
}

function databaseClose() {
    // Closing the database finalizes the statements prepared on it.
    searchStatements = new Map()
    if (db) db.close()
    db = null
}

// MARK: - Searching

// One statement for each number of words in a query, prepared the first time it is needed.
// The rows are ordered so that an exact keyword or kanji comes first, then kanji with a
// reading that is exactly the query, then keywords beginning with the query, then the rest
// in Heisig order. Without the second, "sen" would list "present" and "essence" before 千.
function searchStatement(wordCount) {
    let statement = searchStatements.get(wordCount)
    if (statement) return statement
    const conditions = Array(wordCount).fill("search LIKE ? ESCAPE '\\'")
    statement = db.prepare(`
        SELECT id, kanji, keyword, reading, trim(readings) AS readings, strokes, components, meanings, subText FROM kanji
        WHERE ${conditions.length ? conditions.join(" AND ") : "1"}
        ORDER BY (kanji = ? OR lower(keyword) = ?) DESC,
                 readings LIKE ? ESCAPE '\\' DESC,
                 lower(keyword) LIKE ? ESCAPE '\\' DESC,
                 id
        LIMIT ?
    `)
    searchStatements.set(wordCount, statement)
    return statement
}

function likeEscape(text) {
    return text.replace(/[\\%_]/g, (character) => `\\${character}`)
}

/**
 * The kanji matching a query, best match first.
 *
 * @param {string} query Words that must all appear in the kanji, its keyword, readings
 *     (in kana or in romaji), stroke count, components or meanings. An empty query gives the first kanji in
 *     Heisig order.
 * @param {number} [limit] The most rows to return. Defaults to config.maxResults.
 * @returns {Array<Object>} Rows with id, kanji, keyword, reading (the most common one),
 *     readings (all of them, in kana and romaji), strokes, components, meanings and subText.
 */
function search(query, limit) {
    if (!db) {
        console.error("[hs_kanji-gt] search() before start()")
        return []
    }
    const phrase = (query || "").trim().toLowerCase()
    const words = phrase.split(/\s+/).filter((word) => word.length > 0)
    const parameters = words.map((word) => `%${likeEscape(word)}%`)
    parameters.push(phrase, phrase, `% ${likeEscape(phrase)} %`, `${likeEscape(phrase)}%`,
                    limit || config.maxResults)
    return searchStatement(words.length).all(...parameters)
}

// MARK: - Inserting the kanji

function kanjiInsert(character, window) {
    if (window) window.focus()
    hs.timer.doAfter(config.insertDelay, () => {
        const app = window ? window.application : null
        if (!app || !config.pasteBundleIDs.includes(app.bundleID)) {
            hs.eventtap.keyStrokes(character)
            return
        }
        // Only a string is put back. Anything else that was on the pasteboard is lost.
        const previous = hs.pasteboard.readString()
        hs.pasteboard.writeString(character)
        hs.eventtap.keyStroke(["cmd"], "v")
        if (previous !== null) {
            hs.timer.doAfter(config.pasteRestoreDelay, () => hs.pasteboard.writeString(previous))
        }
    })
}

// MARK: - The chooser

function chooserChoices(query) {
    return search(query).map((row) => ({
        text: row.kanji,
        subText: row.subText,
        kanji: row.kanji
    }))
}

function chooserSelect(choice) {
    const window = previousWindow
    previousWindow = null
    if (choice) kanjiInsert(choice.kanji, window)
}

function chooserShow() {
    if (!chooser) {
        console.error("[hs_kanji-gt] chooserShow() before start()")
        return module.exports
    }
    previousWindow = hs.window.focusedWindow()
    chooser.query = ""
    chooser.show()
    return module.exports
}

function chooserHide() {
    if (chooser) chooser.hide()
    return module.exports
}

function chooserToggle() {
    if (!chooser) return chooserShow()
    return chooser.isVisible ? chooserHide() : chooserShow()
}

// MARK: - Lifecycle

function start() {
    if (chooser) return module.exports
    if (!databaseOpen()) return module.exports
    chooser = hs.chooser.create()
    chooser.placeholder = "Kanji by keyword, reading, strokes or component"
    chooser.visibleRows = config.visibleRows
    chooser.textSize = config.textSize
    chooser.subTextSize = config.subTextSize
    chooser.onSelect = chooserSelect
    chooser.setChoices(chooserChoices)
    return module.exports
}

function stop() {
    if (chooser) {
        chooser.hide()
        chooser.onSelect = null
        chooser.setChoices([])
    }
    chooser = null
    previousWindow = null
    databaseClose()
    return module.exports
}

module.exports = {
    config,
    start,
    stop,
    chooserShow,
    chooserHide,
    chooserToggle,
    search,
    databaseBuild
}
