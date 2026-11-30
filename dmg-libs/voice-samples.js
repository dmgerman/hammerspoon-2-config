// Plays a sample of each text-to-speech voice, one after another, to hear how they sound.
//
// Each voice says its name and a sample sentence, and an alert shows its name, language and
// quality while it speaks. By default only the enhanced voices are played, the larger downloads
// in System Settings → Accessibility → Read & Speak → ⓘ next to System voice. The premium voices
// are left out: the user found them not worth their size (2026-11-30).
//
// The user chose these voices for speech (2026-11-30):
//   English: Ava (Enhanced), com.apple.voice.enhanced.en-US.Ava
//   Spanish: Paulina (Enhanced), com.apple.voice.enhanced.es-MX.Paulina
//   Japanese: Kyoko (Enhanced), com.apple.voice.enhanced.ja-JP.Kyoko, chosen over O-Ren (Enhanced)
//
// Siri's own voices are not among hs.speech.voices(). Two that are come from Siri, as their
// identifiers show: O-Ren (Enhanced), com.apple.ttsbundle.siri_O-Ren_ja-JP_premium, and Martha
// (Enhanced), com.apple.ttsbundle.siri_Martha_en-GB_premium.
//
// From a terminal, through hs2:
//
//   printf '%s\n' 'require(hs.appinfo.configDir + "/dmg-libs/voice-samples.js").voicesSample()' | hs2 --no-prompt
//   printf '%s\n' 'require(hs.appinfo.configDir + "/dmg-libs/voice-samples.js").voicesSample({language: "en-GB", quality: "all"})' | hs2 --no-prompt
//   printf '%s\n' 'require(hs.appinfo.configDir + "/dmg-libs/voice-samples.js").voicesSample({language: ["es", "ja"], quality: "all", gender: "female"})' | hs2 --no-prompt
//   printf '%s\n' 'require(hs.appinfo.configDir + "/dmg-libs/voice-samples.js").voicesStop()' | hs2 --no-prompt
//
// require() keeps this file as it was first loaded until the configuration is reloaded. After
// editing it, reload, or first run: delete require.cache[hs.appinfo.configDir + "/dmg-libs/voice-samples.js"]
//
// hs.speech.voices() was seen to leave out installed enhanced and premium voices until System
// Settings' list of voices had been opened (2026-11-30, hammer2spoons-7bs). If a voice that was
// downloaded is missing, open that list once.

// What each voice says, by the language its code starts with: its name, then a sentence with a
// date and a time, which voices read differently. A language without an entry uses English.
const SAMPLES = {
    en: { intro: (name) => `This is ${name}.`,
        text: "The quick brown fox jumps over the lazy dog. " +
            "On Tuesday, the 3rd of December, the meeting moved to 4:30 in the afternoon." },
    es: { intro: (name) => `Esta es la voz de ${name}.`,
        text: "El veloz murciélago hindú comía feliz cardillo y kiwi. " +
            "El martes 3 de diciembre, la reunión se cambió a las cuatro y media de la tarde." },
    ja: { intro: (name) => `${name}の声です。`,
        text: "今日はとても良い天気ですね。12月3日火曜日の会議は、午後4時半に変更になりました。" }
}

function sampleFor(voice) {
    return SAMPLES[voice.language.split("-")[0]] || SAMPLES.en
}

let speaker = null

/**
 * The voices to sample, sorted by language and name.
 *
 * @param {object} options `quality`: "enhanced", "premium", "default", "all", or a list of
 *        them, by default "enhanced"; `language`: a language code or prefix, such as
 *        "en" or "en-GB", or a list of them; `gender`: "female", "male" or "unspecified"; `novelty`: whether to
 *        include novelty voices such as Zarvox, false by default.
 */
function voicesChosen(options = {}) {
    const qualities = options.quality === "all" ? null
        : [].concat(options.quality || "enhanced")
    const languages = options.language ? [].concat(options.language) : [null]
    return languages.flatMap((language) => hs.speech.voices(language))
        .filter((v) => qualities === null || qualities.includes(v.quality))
        .filter((v) => !options.gender || v.gender === options.gender)
        .filter((v) => options.novelty || !v.isNoveltyVoice)
}

/**
 * Play a sample of each chosen voice, one after another.
 *
 * @param {object} [options] As voicesChosen(), and `text`, the sentence each voice says after
 *        its name, instead of the sample for its language.
 * @returns {string} What is about to be played; the samples continue after it returns.
 */
function voicesSample(options = {}) {
    voicesStop()
    const voices = voicesChosen(options)
    if (!voices.length) {
        hs.ui.alert("No voices match").duration(3).show()
        return "no voices match"
    }
    const mine = hs.speech.create()
    speaker = mine
    ;(async () => {
        for (const [index, voice] of voices.entries()) {
            if (speaker !== mine) return
            hs.ui.alert(`${index + 1} of ${voices.length}: ${voice.name}, ${voice.language}, ${voice.quality}`)
                .duration(8).show()
            const sample = sampleFor(voice)
            const spoken = await mine.speak(`${sample.intro(voice.name)} ${options.text || sample.text}`,
                {voice: voice.identifier, postDelay: 0.8})
            if (!spoken) return
        }
        if (speaker === mine) speaker = null
    })().catch((e) => console.error(`[voice-samples] ${e.message}`))
    return `playing ${voices.length} voices: ${voices.map((v) => v.name).join(", ")}`
}

/** Stop the samples being played, if any. */
function voicesStop() {
    if (speaker) speaker.stop()
    speaker = null
    return "stopped"
}

module.exports = {voicesChosen, voicesSample, voicesStop}
