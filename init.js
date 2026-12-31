console.log("Hey I'm an init.js");

hs.ipc.start();

// hs_interactive-gt provides use(), so it is loaded first and directly, by hs.spoons.load().
// Every Spoon after it is loaded by one use() call, which also applies the Spoon's settings,
// defines its commands and binds its keys. Skip one with `disabled: true` and reload.
const interactive = hs.spoons.load("hs_interactive-gt");

// Hammerspoon 2 loads Spoons only from Spoons/. Two directories hold the Spoons themselves,
// and which one a Spoon is in records who it is for:
//
//   hammer2spoons/Spoons/  published: written to be useful to anyone.
//   dmgSpoons/             this machine only: naming particular devices, accounts and files.
//
// Each Spoon in either is linked from Spoons/ by a symbolic link of the same name.

// The icons on the right of the menu bar, pressed from the keyboard. A port of the
// hs_menubar Spoon in ~/.hammerspoon.
//
// Loaded before every other Spoon, because its start() wraps hs.menubar to record what each
// Spoon gives its own menu bar items. A Spoon loaded before this one registers its menu
// without being recorded, and its item then has to be read through accessibility — which
// cannot see a menu that is only built when it opens, and cannot reach an item that is not
// on screen. On a MacBook with a notch most of them are not.
//
// One command only. The extras themselves are named by the Spoon — mb-nordvpn,
// mb-hammerspoon-2-build — and stay in its own chooser rather than being defined here:
// finding out what to define would mean scanning every process at load, and a command
// defined from that scan would name an application that may since have quit.
interactive.use("hs_menubar-gt", {
    commands: (interactive, menubar) => {
        // Two commands over the same list. The first offers the icons themselves and is
        // quick; the second also offers what is inside each of their menus, which means
        // reading every menu and takes a few seconds.
        interactive.define({
            name: "menubar-choose",
            doc: "Choose a macOS menu bar icon and open it.",
            // This command opens a chooser, so it waits for the command chooser to close
            // first. Created while that one is still closing, its own chooser does not hold
            // the key window and the next thing to draw takes it away.
            runDelay: 0.05,
            fn: () => menubar.choose()
        });

        interactive.define({
            name: "menubar-choose-deep",
            doc: "Choose a macOS menu bar icon or any entry inside its menu. Slower: every menu is read.",
            runDelay: 0.05,
            fn: () => menubar.choose(true)
        });

        // The menu bar holds more than the notch leaves room for, and what does not fit is
        // put somewhere it cannot be seen rather than dropped. This shows that remainder
        // below the menu bar for a few seconds. No runDelay: it draws rather than opening a
        // chooser, so it has nothing to wait for.
        // Named peek, and bound to peek(), because it takes itself away after peekSeconds.
        // peekToggle() is the one to bind instead if peekSeconds is set to 0, which leaves
        // the strip up until something dismisses it; then it really is a toggle and the
        // command should be renamed menubar-peek-toggle to say so.
        interactive.define({
            name: "menubar-peek",
            doc: "Show the menu bar icons that cannot be seen, in a strip below the menu bar.",
            fn: () => menubar.peek()
        });
    },
    keys: [
        [["cmd", "ctrl", "alt", "shift"], "m", "menubar-choose"],
        [["cmd", "ctrl", "alt", "shift"], "n", "menubar-choose-deep"],
        [["cmd", "ctrl", "alt", "shift"], "b", "menubar-peek"]
    ]
});

interactive.use("hs_time-gt", {
    // Carried over from dmg_load_spoon_hs_time() in ~/.hammerspoon/dmg-functions.lua.
    // width was 1000 there to fit this format; "full" spans the screen instead, so it
    // cannot be truncated. alt-t shows it, as it did in version 1; the binding is with
    // the others at the foot of this file.
    config: {
        format: "Every second counts:\n%a %d %b %X",
        textSize: 75,
        showDuration: 3,
        width: "full"
    },
    commands: (interactive, clock) => {
        interactive.define({
            name: "time-show",
            doc: "Show the clock for a few seconds.",
            fn: () => clock.show()
        });

        interactive.define({
            name: "time-show-persistent",
            doc: "Show the clock until it is dismissed with Escape.",
            fn: () => clock.showPersistent()
        });

        interactive.define({
            name: "time-hide",
            doc: "Hide the clock.",
            fn: () => clock.hide()
        });

        interactive.define({
            name: "time-format-set",
            doc: "Change the clock's time format, in strftime terms such as %H:%M:%S.",
            interactive: [{ name: "format", reader: interactive.readers.string.prompted, default: "%H:%M" }],
            fn: (format) => {
                clock.config.format = format;
                return clock.formatTime(format);
            }
        });
    }
});

// Collects what ~/.hammerspoon did in hs_network.spoon and the network_* functions of
// hs_annoyances.spoon. config.ignoredNetworks names the networks whose name is not worth
// announcing — home and the office; it is left empty until the announcements have been
// watched for a while.
interactive.use("hs_network-gt", {
    config: {
        // The banner naming the network, every minute rather than the Spoon's two.
        bannerInterval: 60,

        // Networks whose name the banner does not show.
        ignoredNetworks: ["mylittledmgnetwork8-5"],

        // No Shortcut for the network's name: hs.wifi reads it directly.
        //
        // The Spoon runs a Shortcut by default because macOS treats an SSID as location data
        // and hs.wifi returns null for it until Location Services is authorized. That
        // authorization has now been granted to Hammerspoon 2, so hs.wifi.currentNetwork()
        // answers and the Shortcut is redundant. Both returned "shonan-village-center" when
        // this was changed.
        //
        // It is also less intrusive. macOS shows the Shortcuts icon in the menu bar for as
        // long as any Shortcut runs, so asking the name once a minute made that icon appear
        // and vanish all day, and each run spawned a process to answer a question hs.wifi
        // answers in the process already running.
        //
        // Set this back to "dmg-ssid" if Location Services is ever withdrawn; without either,
        // the Spoon falls back to naming the interface, as iface:en0.
        nameShortcut: null
    },
    commands: (interactive, network) => {
        // Every threshold is per network, and the one to act on is the one in use. Reading
        // its name means running a Shortcut, so these commands return that promise.
        const forCurrentNetwork = (fn) => () =>
            network.networkName().then((name) => name ? fn(name) : "no network");

        interactive.define({
            name: "network-name-show",
            doc: "Show the name of the current network, whether or not it is ignored.",
            fn: () => network.networkNameShow(true)
        });

        interactive.define({
            name: "network-mute",
            doc: "Stop alerting about traffic on the current network. Its traffic is still counted.",
            fn: forCurrentNetwork((name) => network.networkMute(name))
        });

        interactive.define({
            name: "network-unmute",
            doc: "Alert about traffic on the current network again.",
            fn: forCurrentNetwork((name) => network.networkUnmute(name))
        });

        interactive.define({
            name: "network-delta-set",
            doc: "Alert every this many MB consumed on the current network, replacing its other thresholds. 0 stops the alerts.",
            interactive: [{ name: "megabytes", reader: interactive.readers.number.prompted, default: 100 }],
            fn: (megabytes) => network.networkName().then((name) => name
                ? network.thresholdsSet(name, { delta: megabytes > 0 ? megabytes * 1024 ** 2 : null })
                : "no network")
        });

        interactive.define({
            name: "network-cap-set",
            doc: "Alert once when this many MB have been consumed on the current network this session, replacing its other thresholds. 0 removes the cap.",
            interactive: [{ name: "megabytes", reader: interactive.readers.number.prompted, default: 1024 }],
            fn: (megabytes) => network.networkName().then((name) => name
                ? network.thresholdsSet(name, { absolute: megabytes > 0 ? [megabytes * 1024 ** 2] : [] })
                : "no network")
        });

        interactive.define({
            name: "network-alerts-pause-or-resume",
            doc: "Silence every traffic alert, or allow them again. Counting continues either way.",
            fn: () => network.alertsToggle()
        });

        interactive.define({
            name: "network-tracking-pause-or-resume",
            doc: "Freeze the traffic counters, or start counting again.",
            fn: () => network.trackingToggle()
        });

        interactive.define({
            name: "network-session-reset",
            doc: "Zero the counters for this connection. Cumulative totals are kept.",
            fn: () => network.sessionReset()
        });

        interactive.define({
            name: "network-cumulative-reset",
            doc: "Zero the cumulative total for a network, or for every network when left blank.",
            interactive: [{ name: "network", reader: interactive.readers.string.prompted, default: "" }],
            fn: (name) => network.cumulativeReset(name === "" ? null : name)
        });
    }
});

// kitty's tabs, which macOS window switching cannot see into: every tab is the same
// window. A port of the hs_kitty Spoon in ~/.hammerspoon, reduced to the parts about tabs.
//
// The Spoon creates a tab from a title and a command and knows nothing else about them.
// Which tabs are worth a key belongs here.
interactive.use("hs_kitty-gt", {
    commands: (interactive, kitty) => {
        interactive.define({
            name: "kitty-tab-choose",
            doc: "Choose one of kitty's tabs and switch to it.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => kitty.chooseTab()
        });

        interactive.define({
            name: "kitty-tab-new",
            doc: "Create a kitty tab with a title.",
            interactive: [{ name: "title", reader: interactive.readers.string.prompted }],
            fn: (title) => kitty.newTab(title)
        });

        interactive.define({
            name: "kitty-tab-list",
            doc: "List kitty's tabs and what is running in them, to the console.",
            fn: () => kitty.list().then((rows) => {
                for (const row of rows) console.log(row);
                return `${rows.length} tabs`;
            })
        });

        // Tabs I always want, each reached by name and created on the first press. The
        // Spoon takes a title and a command; which tabs exist is this configuration's
        // business.
        const tab = (name, title, doc, command) => interactive.define({
            name: name,
            doc: doc,
            fn: () => kitty.goToTab(title, command)
        });

        tab("kitty-tab-neon", "neon", "Switch to the neon tab, opening the tunnel if it is not there.",
            "autossh neon");
    },
    keys: [
        [["cmd", "ctrl", "alt"], "k", "kitty-tab-choose"]
    ]
});

// Keyboard layouts and input methods, by name rather than by cycling with ⌃Space. A port
// of setInputMethod() and toggle_jp() from the hs_annoyances Spoon in ~/.hammerspoon, with
// the two chords they were bound to there.
//
// The Spoon's own defaults are the layout and the Kotoeri input modes this machine has
// enabled, so there is nothing to set here.
interactive.use("hs_keyboard-gt", {
    commands: (interactive, keyboard) => {
        interactive.define({
            name: "keyboard-method-toggle",
            doc: "Switch between the default keyboard layout and the Japanese input method.",
            fn: () => keyboard.methodToggle()
        });

        interactive.define({
            name: "keyboard-kana-toggle",
            doc: "Switch between Hiragana and Katakana.",
            fn: () => keyboard.kanaToggle()
        });

        interactive.define({
            name: "keyboard-layout-default",
            doc: "Return to the default keyboard layout, turning off any input method.",
            fn: () => keyboard.layoutDefault()
        });

        interactive.define({
            name: "keyboard-select",
            doc: "Choose a keyboard layout or input method and switch to it.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => keyboard.select()
        });

        interactive.define({
            name: "keyboard-current-show",
            doc: "Name the keyboard layout and input method in use.",
            fn: () => keyboard.currentShow()
        });
    },
    keys: [
        [["cmd", "ctrl"], "\\", "keyboard-method-toggle"],
        [["cmd", "ctrl", "alt"], "\\", "keyboard-kana-toggle"]
    ]
});

// Japanese dictionary lookup and translation, shown in a floating panel. A port of the hs_jp
// Spoon in ~/.hammerspoon. The DeepL and Google keys are read from ~/.authinfo.gpg; the
// Spoon's readme comment names the entries it looks for.
interactive.use("hs_jp-gt", {
    commands: (interactive, jp) => {
        interactive.define({
            name: "jp-selection-define",
            doc: "Look up the selected word in the Japanese dictionary, and show the definition.",
            fn: () => jp.selectionDefine()
        });

        interactive.define({
            name: "jp-selection-translate",
            doc: "Translate the selection between Japanese and English with the current backend, and show the translation.",
            fn: () => jp.selectionTranslate()
        });

        // One command per backend, so that each can have its own key in the menu.
        for (const backend of jp.backends()) {
            interactive.define({
                name: `jp-selection-translate-${backend}`,
                doc: `Translate the selection between Japanese and English with ${jp.backendLabel(backend)}, and show the translation.`,
                fn: () => jp.selectionTranslate(backend)
            });
        }

        interactive.define({
            name: "jp-translate-backend-select",
            doc: "Choose the backend jp-selection-translate uses, until the next reload.",
            fn: () => jp.translateBackendSelect()
        });

        interactive.define({
            name: "jp-selection-jisho",
            doc: "Show jisho.org's page for the selection in the Japanese panel.",
            fn: () => jp.selectionJisho()
        });

        interactive.define({
            name: "jp-selection-say",
            doc: "Say the selection aloud in Japanese, with Kyoko (Enhanced).",
            fn: () => jp.selectionSay()
        });

        interactive.define({
            name: "jp-panel-toggle",
            doc: "Hide the Japanese panel, or show it again with what it last held.",
            fn: () => jp.panelToggle()
        });

        interactive.define({
            name: "jp-panel-hide",
            doc: "Hide the Japanese panel, keeping what it holds.",
            fn: () => jp.panelHide()
        });
    }
});

// Choose a kanji by its Heisig keyword, reading, stroke count or components, and type it.
// A port of the hs_heisig Spoon in ~/.hammerspoon. That one was bound to cmd-ctrl-alt k,
// which kitty-tab-choose has here, so this one has no key yet.
interactive.use("hs_kanji-gt", {
    commands: (interactive, kanji) => {
        interactive.define({
            name: "kanji-chooser-toggle",
            doc: "Open the kanji chooser, or close it when it is already open. The chosen kanji is typed into the focused window.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => kanji.chooserToggle()
        });

        interactive.define({
            name: "kanji-database-build",
            doc: "Rebuild the kanji database from the Spoon's kanji-all.json.",
            fn: () => kanji.databaseBuild()
        });
    }
});

// Menus are defined once and displayed on any device: on screen by hs_menu-gt, and on the
// Stream Deck by hs_streamdeckMenus-gt. Editing menus.js takes effect on the next reload.
const menus = require(hs.appinfo.configDir + "/menus.js");

// Runs a command through /bin/sh for its effect, and logs it on the console when it fails.
// hs.task.runAsync() resolves when the command exits zero, and otherwise rejects with an Error
// that holds the exit code and the output. Resolves to whether the command succeeded.
function shellRunLogging(label, command) {
    return hs.task.runAsync("/bin/sh", ["-c", command]).then(() => true, (error) => {
        const detail = String(error.stderr || error.stdout || error.message || "").trim();
        console.error(`[${label}] command failed (exit ${error.exitCode})` +
            (detail ? `: ${detail}` : "") + `: ${command}`);
        return false;
    });
}

// Runs a hs_interactive-gt command named in a dictation; used as a hs_whisper-gt processor.
const voiceCommands = require(hs.appinfo.configDir + "/dmg-libs/voice-commands.js");

// Switch to a Chrome tab rather than to Chrome. focusTabChrome.py lists Chrome's tabs,
// focuses the first whose URL or title contains what was asked for, and opens the address
// when none does. Chrome is raised afterwards, on a delay so it does not beat the script:
// focusing a tab selects it within Chrome without bringing Chrome forward.
//
// setFrontmost() rather than launchOrFocus(), so that only the Chrome window holding the
// tab is raised and Chrome's other windows stay where they are.
//
// PATH is set because the script runs under `env python3` and calls terminal-notifier,
// and Hammerspoon's shell does not read the profile that puts either on PATH.
const chromeTab = (() => {
    const script = "/Users/dmg/bin/focusTabChrome.py";
    const path = "/Users/dmg/.config/dmg/python/bin:/opt/homebrew/bin";
    const quote = (s) => "'" + String(s).replace(/'/g, "'\\''") + "'";

    return (field, match, fallback) => {
        const command = `PATH=${quote(path)}:"$PATH" ${quote(script)} ` +
            `${quote(field)} ${quote(match)} ${quote(fallback)}`;

        hs.timer.doAfter(0.4, () => {
            const chrome = hs.application.matchingBundleID("com.google.Chrome");
            if (chrome) chrome.setFrontmost(false);
            else hs.application.launchOrFocus("com.google.Chrome");
        });

        return shellRunLogging("chrome", command);
    };
})();

interactive.define({
    name: "chrome-focus-url",
    doc: "Switch to the Chrome tab whose URL contains this, opening it if none does.",
    interactive: [{ name: "url", reader: interactive.readers.string.prompted, default: "https://" }],
    fn: (url) => chromeTab("url", url, "force")
});

interactive.define({
    name: "chrome-focus-title",
    doc: "Switch to the Chrome tab whose title contains this, opening a URL if none does.",
    interactive: [
        { name: "title", reader: interactive.readers.string.prompted },
        { name: "url", reader: interactive.readers.string.prompted, default: "https://" }
    ],
    fn: (title, url) => chromeTab("title", title, url)
});

// The Spoon runs elisp; which elisp is this configuration's business, so these commands
// live here rather than in a Spoon that is meant to be publishable.
interactive.use("hs_emacs-gt", {
    commands: (interactive, emacs) => {
        const elispCommand = (name, doc, elisp) => interactive.define({
            name: name,
            doc: doc,
            fn: () => emacs.executeAndRaise(elisp)
        });

        elispCommand("emacs-bookmarks", "Show the Emacs bookmarks.", "(bookmark-gt-list)");
        elispCommand("emacs-agenda", "Show the org agenda.", "(dmg-agenda)");
        elispCommand("emacs-daily", "Go to today's daily note.", "(dmg-goto-daily-today)");
        elispCommand("emacs-habits", "Show habits.", "(dmg-habits)");
        elispCommand("emacs-capture", "Capture an org-roam note.", "(org-roam-capture)");
        elispCommand("emacs-progress", "Record progress, without a link.",
                     "(call-interactively #'dmg-progress-no-link)");
        elispCommand("emacs-quick-todo", "Add a quick todo.", "(dmg-quick-todo)");
        elispCommand("emacs-oniwaban-voice-execute", "Run oniwaban's command by voice, in Emacs.",
                     "(call-interactively #'oniwaban-gt-execute-with-voice)");

        interactive.define({
            name: "emacs-execute",
            doc: "Run elisp in Emacs and bring it forward.",
            interactive: [{ name: "elisp", reader: interactive.readers.string.prompted, default: "(message \"hello\")" }],
            fn: (elisp) => emacs.executeAndRaise(elisp)
        });

        interactive.define({
            name: "emacs-keys-toggle",
            doc: "Turn the keys forwarded to Emacs on or off.",
            fn: () => emacs.toggleAllKeys()
        });

        interactive.define({
            name: "emacs-edit-selection",
            doc: "Edit the selected text in Emacs, and paste the result back``.",
            fn: () => emacs.editSelection()
        });

        interactive.define({
            name: "emacs-edit-all",
            doc: "Edit the whole of the focused text field in Emacs.",
            fn: () => emacs.editAll()
        });

        // Two of my own, carried over from emh:emacs_tab_jump and emh:claude_manager in
        // ~/.hammerspoon/dmg-functions.lua. Both name elisp that lives in my Emacs
        // configuration rather than anything Hammerspoon provides, which is why they are
        // defined here and not in hs_emacs-gt.
        interactive.define({
            name: "emacs-tab-manager",
            doc: "Choose from the browser's tabs and bookmarks in Emacs.",
            // The argument says whether a browser is what asked. Called from Chrome it
            // passes t, so the chooser opens in a frame over the browser rather than
            // taking Emacs's own frame; from anywhere else, nil.
            fn: () => {
                const front = hs.application.frontmost();
                const fromChrome = front && front.bundleID === "com.google.Chrome";
                return emacs.executeAndRaise(
                    `(dmg-www-url-jump-in-frame ${fromChrome ? "t" : "nil"})`);
            }
        });

        interactive.define({
            name: "emacs-claude-manager",
            doc: "Choose from the Claude sessions running in kitty, from Emacs.",
            fn: () => emacs.executeAndRaise("(kitty-gt-claude-sessions)")
        });
    },
    // The chords these had in ~/.hammerspoon. The two editing chords were editWithEmacs's.
    keys: [
        [["cmd", "ctrl"], ".", "emacs-tab-manager"],
        [["cmd", "ctrl"], "'", "emacs-claude-manager"],
        [["cmd", "ctrl", "alt"], "e", "emacs-edit-selection"],
        [["cmd", "ctrl", "alt", "shift"], "e", "emacs-edit-all"]
    ]
});

interactive.use("hs_menu-gt", {
    // `config` is merged over the Spoon's own, one key deep, so top-level settings belong
    // here and anything nested — config.screen — has to go in `after` instead, or the
    // whole nested object would be replaced.
    config: {
        alpha: 0.7
    },

    commands: (interactive, menu) => {
        interactive.define({
            name: "menu-show",
            doc: "Show the main menu on screen, where it was last left.",
            fn: () => menu.onScreenShow(menus.rootMenu, { name: "Root" })
        });

        interactive.define({
            name: "menu-show-buses",
            doc: "Show the bus menu on screen.",
            fn: () => menu.onScreenShow(menus.busMenu, { name: "Buses" })
        });

        interactive.define({
            name: "menu-show-windows",
            doc: "Show the window menu on screen.",
            fn: () => menu.onScreenShow(menus.windowMenu, { name: "Windows" })
        });

        interactive.define({
            name: "menu-show-music",
            doc: "Show the music menu on screen.",
            fn: () => menu.onScreenShow(menus.musicMenu, { name: "Music" })
        });

        interactive.define({
            name: "menu-show-whisper",
            doc: "Show the dictation menu on screen.",
            fn: () => menu.onScreenShow(menus.whisperMenu, { name: "Whisper" })
        });

        interactive.define({
            name: "menu-show-jp",
            doc: "Show the Japanese menu on screen.",
            fn: () => menu.onScreenShow(menus.jpMenu, { name: "Japanese" })
        });

        interactive.define({
            name: "menu-hide",
            doc: "Dismiss the on-screen menu.",
            fn: () => menu.onScreenHide()
        });
    },

    // The same chord shows the menu and dismisses it, since menu-show toggles.
    keys: [
        [["cmd", "ctrl", "alt"], "z", "menu-show"],
        [["cmd", "ctrl", "alt"], "m", "menu-show-music"],
        [["cmd", "ctrl", "alt"], "w", "menu-show-whisper"],
        [["cmd", "ctrl", "alt"], "j", "menu-show-jp"],
        [["alt"], "w", "menu-show-windows"]
    ]
});

interactive.use("hs_countdown-gt", {
    config: {
        defaultLenMinutes: 25,
        alertSound: "Sonar"
    },
    commands: (interactive, countDown) => {
        interactive.define({
            name: "countdown-start",
            doc: "Start a countdown for the default number of minutes.",
            fn: () => countDown.countdownStart()
        });

        interactive.define({
            name: "countdown-start-for",
            doc: "Start a countdown for a given number of minutes.",
            interactive: [{ name: "minutes", reader: interactive.readers.number.prompted, default: 25 }],
            fn: (minutes) => countDown.countdownStart(minutes)
        });

        interactive.define({
            name: "countdown-until-start",
            doc: "Start a countdown ending at a time of day, as hh:mm on a 24-hour clock, or h:mm am / pm.",
            interactive: [{ name: "time", reader: interactive.readers.string.prompted, default: "10:30" }],
            fn: (time) => countDown.countdownUntilStart(time)
        });

        interactive.define({
            name: "countdown-pause-toggle",
            doc: "Pause a running countdown, or resume a paused one.",
            fn: () => countDown.pauseToggle()
        });

        interactive.define({
            name: "countdown-cancel",
            doc: "Cancel the running countdown.",
            fn: () => countDown.countdownCancel()
        });

        interactive.define({
            name: "countdown-progress-set",
            doc: "Move the running countdown to a point in its progress, 0.0 to 1.0.",
            interactive: [{ name: "progress", reader: interactive.readers.number.prompted, default: 0.5 }],
            fn: (progress) => countDown.progressSet(progress)
        });

        interactive.define({
            name: "countdown-menu-show",
            doc: "Show the countdown menu on screen.",
            fn: () => countDown.menuShow()
        });
    },
    keys: [
        [["cmd", "ctrl", "alt"], "t", "countdown-menu-show"]
    ]
});

// A port of ClipboardTool.spoon, loaded in ~/.hammerspoon by dmg_load_clipboard(). The
// two chords are the ones it bound there. Everything the chooser offers is also a
// command, so the history can be managed without opening it.
interactive.use("hs_clipboard-gt", {
    commands: (interactive, clipboard) => {
        interactive.define({
            name: "clipboard-show",
            doc: "Open the clipboard history.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => clipboard.historyShow()
        });

        interactive.define({
            name: "clipboard-toggle",
            doc: "Open the clipboard history, or close it when it is already open.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => clipboard.historyToggle()
        });

        interactive.define({
            name: "clipboard-clear",
            doc: "Empty the clipboard history and the pasteboard.",
            fn: () => clipboard.historyClear()
        });

        interactive.define({
            name: "clipboard-last-delete",
            doc: "Drop the newest entry, for when something was copied that should not have been.",
            fn: () => clipboard.historyLastDelete()
        });

        interactive.define({
            name: "clipboard-paste-on-select-toggle",
            doc: "Whether selecting an entry also types cmd-V into the window underneath.",
            fn: () => clipboard.pasteOnSelectToggle()
        });
    },

    // v1 had these on show_clipboard and toggle_clipboard.
    keys: [
        [["cmd", "ctrl", "alt"], "v", "clipboard-show"],
        [["cmd", "ctrl", "alt", "shift"], "v", "clipboard-toggle"]
    ]
});

interactive.use("hs_appleMusic-gt", {
    // In the synchronized directory, next to hs_atelier-gt's layouts, so that every computer
    // reads the same list.
    config: {
        albumListPath: `${hs.fs.homeDirectory()}/sync/roam/hs2/albums.txt`
    },
    commands: (interactive, music) => {
        const command = (name, doc, fn) => interactive.define({ name: name, doc: doc, fn: fn });

        command("appleMusic-play-pause", "Play or pause Apple Music.", () => music.playPauseToggle());
        command("appleMusic-play", "Start or resume playing in Apple Music.", () => music.play());
        // Pauses rather than stopping: after a stop, playing again restarts the album.
        command("appleMusic-pause", "Pause Apple Music, if it is playing.", () => {
            music.isPlaying().then((playing) => { if (playing) music.playPauseToggle(); });
        });
        command("appleMusic-track-next", "Skip to the next track.", () => music.trackNext());
        command("appleMusic-track-previous", "Go back to the previous track.", () => music.trackPrevious());
        command("appleMusic-album-next", "Skip forward to the next album.", () => music.albumNext());
        command("appleMusic-album-previous", "Skip back to the previous album.", () => music.albumPrevious());
        command("appleMusic-track-current-show", "Show the track playing, and copy it.", () => music.currentTrackShow());
        command("appleMusic-volume-show", "Show Apple Music's volume.", () => music.volumeShow());
        command("appleMusic-focus", "Bring Apple Music forward.", () => music.focus());
        command("appleMusic-album-random-play", "Play a random album from the list.", () => music.albumRandomPlay());
        interactive.define({
            name: "appleMusic-album-choose",
            doc: "Choose an album from the list and play it.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => music.albumChoose()
        });
        command("appleMusic-current-album-add", "Add the album playing to the list.", () => music.currentAlbumAdd());
        command("appleMusic-auto-play-toggle", "Turn auto-play on or off.", () => music.autoPlayToggle());

        // The system's output volume, not Music's own. The prompt opens showing the volume
        // now, and refuses anything outside 0 to 100 rather than clamping it silently.
        interactive.define({
            name: "system-volume-set",
            doc: "Set the system's output volume, as a percentage.",
            interactive: [{
                name: "volume (0-100)",
                reader: interactive.readers.number.ranged({
                    min: 0,
                    max: 100,
                    current: () => music.systemVolume()
                })
            }],
            fn: (percent) => music.systemVolumeSet(percent)
        });

        interactive.define({
            name: "system-volume-adjust",
            doc: "Change the system's output volume by a percentage, which may be negative.",
            interactive: [{ name: "delta", reader: interactive.readers.number.prompted, default: 10 }],
            fn: (delta) => {
                const now = music.systemVolume();
                if (now === null) {
                    hs.alert.show("The output device has no adjustable volume");
                    return null;
                }
                return music.systemVolumeSet(now + Number(delta));
            }
        });

        interactive.define({
            name: "appleMusic-volume-adjust",
            doc: "Change Apple Music's volume by an amount, which may be negative.",
            interactive: [{ name: "delta", reader: interactive.readers.number.prompted, default: 10 }],
            fn: (delta) => music.volumeAdjust(delta)
        });

        interactive.define({
            name: "appleMusic-volume-set",
            doc: "Set Apple Music's volume, 0 to 100.",
            interactive: [{ name: "level", reader: interactive.readers.number.prompted, default: 50 }],
            fn: (level) => music.volumeSet(level)
        });

        interactive.define({
            name: "appleMusic-album-play",
            doc: "Play an album, given the band and the album.",
            interactive: [
                { name: "band", reader: interactive.readers.string.prompted },
                { name: "album", reader: interactive.readers.string.prompted }
            ],
            fn: (band, album) => music.albumPlay(band, album)
        });
    }
});

// Ported from dmg-url.lua. Loaded after hs_emacs-gt, which it reaches through hs.spoons
// for the "emacs" route and for add-video. Its start() claims http and https, so loading
// it is what puts Hammerspoon 2 in charge of links; url-default-browser-restore gives
// them back.
interactive.use("hs_url-gt", {
    commands: (interactive, url) => {
        interactive.define({
            name: "url-route-switch",
            doc: "Choose how URLs are routed, or stop handling them.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => url.switchRoute()
        });

        interactive.define({
            name: "url-route-emacs",
            doc: "Route URLs through Emacs browse-url, when Emacs is running.",
            fn: () => url.useEmacs()
        });

        interactive.define({
            name: "url-route-patterns",
            doc: "Route URLs by the pattern table.",
            fn: () => url.usePatterns()
        });

        interactive.define({
            name: "url-route-show",
            doc: "Report which route URLs are taking.",
            fn: () => {
                const state = url.route();
                const message = state.configured === state.effective
                    ? `URLs routed by ${state.effective}`
                    : `URLs routed by ${state.effective}, ${state.configured} is configured`;
                hs.ui.alert(message).duration(3).show();
                return state;
            }
        });

        interactive.define({
            name: "url-default-browser-set",
            doc: "Make Hammerspoon 2 the system handler for http and https.",
            fn: () => url.setAsDefaultBrowser()
        });

        interactive.define({
            name: "url-default-browser-restore",
            doc: "Give http and https back to the handler displaced earlier.",
            interactive: [{ name: "bundleID", reader: interactive.readers.string.prompted, optional: true, default: "org.hammerspoon.Hammerspoon" }],
            fn: (bundleID) => url.restoreDefaultBrowser(bundleID)
        });
    }
});

interactive.use("hs_hass-gt", {
    commands: (interactive, hass) => {
        interactive.define({
            name: "hass-office-brightness-set",
            doc: "Set the office dimmer to a brightness, 1 to 255.",
            interactive: [{ name: "brightness", reader: interactive.readers.number.prompted, default: 128 }],
            fn: (brightness) => hass.officeDimmerOn(brightness)
        });

        interactive.define({
            name: "hass-office-on",
            doc: "Switch the office dimmer on at its last brightness.",
            fn: () => hass.officeLightOn()
        });

        interactive.define({
            name: "hass-office-off",
            doc: "Switch the office dimmer off.",
            fn: () => hass.officeLightOff()
        });

        interactive.define({
            name: "hass-office-toggle",
            doc: "Toggle the office dimmer.",
            fn: () => hass.officeLightToggle()
        });

        interactive.define({
            name: "hass-teac-toggle",
            doc: "Toggle the Teac amplifier.",
            fn: () => hass.teacToggle()
        });

        interactive.define({
            name: "hass-teac-volume-up",
            doc: "Raise the Teac's volume by one step.",
            fn: () => hass.teacVolumeUp()
        });

        interactive.define({
            name: "hass-teac-volume-down",
            doc: "Lower the Teac's volume by one step.",
            fn: () => hass.teacVolumeDown()
        });

        interactive.define({
            name: "hass-marantz-toggle",
            doc: "Switch the Marantz on if it is off, and off if it is on.",
            fn: () => hass.marantzToggle()
        });

        interactive.define({
            name: "hass-marantz-select",
            doc: "Make the Marantz the default audio output, if it is on.",
            fn: () => hass.selectMarantz()
        });

        interactive.define({
            name: "hass-desk-amps-toggle",
            doc: "Toggle both desk amplifiers, the Marantz and the Teac.",
            fn: () => hass.deskAmpToggle()
        });
    }
});

// menuSet runs through `after`, which use() calls before the Spoon's start(), so every
// deck already has its menu by the time start() attaches to the hardware. The Back key keeps
// the icon from icons/, where the Spoon's default is a system symbol.
interactive.use("hs_streamdeckMenus-gt", {
    config: { backButton: { label: "Back", icon: "back.png", background: "#202020" } },
    after: (deck) => {
        deck.menuSet("A00NA33332Q8DH", menus.rootMenu, "Root");
        deck.defaultMenuSet(menus.rootMenu, "Root");
    }
});

// Every window operation lives in the Spoon, so that its undo history has one place
// through which all of them pass. A command here is a name and a docstring over it.
interactive.use("hs_window-gt", {
    commands: (interactive, win) => {
        // hs_window-gt's exported functions read an omitted argument themselves: the focused
        // window, or a window chosen in a chooser when none is focused. So does every other
        // argument they take, such as the second window of a swap. The commands therefore
        // call them without arguments.
        const command = (name, doc, fn) => interactive.define({ name: name, doc: doc, fn: fn });

        // A window method, not a function of the Spoon, so it reads its window here.
        const onWindow = (name, doc, fn) => interactive.define({
            name: name,
            doc: doc,
            interactive: [{ name: "window", reader: interactive.readers.window.auto }],
            fn: fn
        });

        command("window-maximize", "Fill the screen with a window.", () => win.maximize());
        command("window-left-half", "Move a window to the left half of its screen.", () => win.leftHalf());
        command("window-right-half", "Move a window to the right half of its screen.", () => win.rightHalf());
        command("window-top-half", "Move a window to the top half of its screen.", () => win.topHalf());
        command("window-bottom-half", "Move a window to the bottom half of its screen.", () => win.bottomHalf());
        command("window-left-third", "Move a window to the left third of its screen.", () => win.leftThird());
        command("window-center-third", "Move a window to the middle third of its screen.", () => win.centerThird());
        command("window-right-third", "Move a window to the right third of its screen.", () => win.rightThird());
        command("window-left-two-thirds", "Move a window to the left two thirds of its screen.", () => win.leftTwoThirds());
        command("window-right-two-thirds", "Move a window to the right two thirds of its screen.", () => win.rightTwoThirds());
        command("window-top-left", "Move a window to the top left quarter of its screen.", () => win.topLeft());
        command("window-top-right", "Move a window to the top right quarter of its screen.", () => win.topRight());
        command("window-bottom-left", "Move a window to the bottom left quarter of its screen.", () => win.bottomLeft());
        command("window-bottom-right", "Move a window to the bottom right quarter of its screen.", () => win.bottomRight());
        command("window-center", "Centre a window on its screen, keeping its size.", () => win.center());

        command("window-vertical-maximize", "Fill the screen's height, keeping the width.", () => win.verticalMaximize());
        command("window-horizontal-maximize", "Fill the screen's width, keeping the height.", () => win.horizontalMaximize());
        command("window-half-height", "Halve a window's height, keeping the top edge.", () => win.halfHeight());
        command("window-half-width", "Halve a window's width, keeping the left edge.", () => win.halfWidth());

        command("window-move-by-own-size-left", "Move a window left by its own width.", () => win.moveByOwnSize("left"));
        command("window-move-by-own-size-right", "Move a window right by its own width.", () => win.moveByOwnSize("right"));
        command("window-move-by-own-size-up", "Move a window up by its own height.", () => win.moveByOwnSize("up"));
        command("window-move-by-own-size-down", "Move a window down by its own height.", () => win.moveByOwnSize("down"));

        command("window-to-screen-move-next", "Move a window to the next screen.", () => win.windowToScreenMove("next"));
        command("window-to-screen-move-previous", "Move a window to the previous screen.", () => win.windowToScreenMove("previous"));
        command("window-with-previous-swap", "Swap a window's position with the window behind it.", () => win.windowWithPreviousSwap());
        command("window-to-back-send", "Put a window behind all the others.", () => win.windowToBackSend());
        command("mouse-window-center", "Put the pointer in the middle of a window.", () => win.mouseWindowCenter());
        command("window-info", "Show the application, title, screen and frame of a window.", () => win.info());

        command("window-screenshot", "Copy a window to the clipboard and save it as a PNG.", () => win.screenshot());

        onWindow("window-fullscreen-toggle", "Enter or leave fullscreen for a window.", (w) => w.toggleFullscreen());
        onWindow("window-minimize", "Minimize a window.", (w) => w.minimize());

        command("window-tile-with", "Put a chosen window on the left half of this window's screen, and this one on the right.",
            () => win.tileWith());
        command("window-with-window-swap", "Exchange this window's position and size with a chosen window's.",
            () => win.windowWithWindowSwap());

        command("window-undo", "Put a window back where it was. Again to go further back.", () => win.undo());

        command("window-redo", "Cancel a run of window-undo.", () => win.redo());

        command("window-previous", "Focus the window that had focus before this one.", () => win.windowPrevious());

        command("mouse-window-center-next", "Put the pointer in the middle of the next window.", () => win.mouseWindowCenterNext());

        command("mouse-screen-center", "Put the pointer in the middle of the focused window's screen.", () => win.mouseScreenCenter());

        // hs_window-gt waits for the number key itself, by capturing the next key press.
        command("key-to-window-attach", "Attach a window to a number key, so that key with alt focuses it from then on.", () => win.keyToWindowAttach());

        command("keys-all-detach", "Release every number key a window has been attached to.", () => win.keysAllDetach());

        command("mouse-screen-center-next", "Put the pointer in the middle of the next screen.", () => win.mouseScreenCenterNext());

        command("window-isolation-toggle", "Dim everything except the focused window, or stop dimming.", () => win.isolationToggle());

        command("window-fraction-width", "Set a window's width to a fraction of its screen, chosen from 1/2 to 1/8.",
            () => win.fractionWidth());

        interactive.define({
            name: "window-focus",
            doc: "Choose a window by title and focus it.",
            interactive: [{ name: "window", reader: interactive.readers.window.prompted }],
            fn: (w) => w.focus()
        });

        command("window-to-screen-move", "Move a window to a chosen screen, keeping its relative position and size.",
            () => win.windowToScreenMove());
    },
    keys: [
        [["alt"], "m", "window-maximize"]
    ]
});

// Switching between windows, as hs_select_window did in the Hammerspoon 1 configuration.
// The Spoon takes the most-recently-used order from Hammerspoon 2's hs.windowfilter, so nothing
// here has to arrange that.
//
// No keys are bound. These are reachable from the command chooser and can go in a menu; a
// switcher is worth a key, but which one is not settled yet.
interactive.use("hs_selectWindow-gt", {
    config: {
        // A window chosen on a screen showing a fullscreen window is moved to the next
        // screen that is not showing one, rather than replacing the fullscreen window.
        fullscreenScreenSkip: true
    },
    commands: (interactive, switcher) => {
        interactive.define({
            name: "window-select",
            doc: "Choose a window to switch to, from every window, most recently used first.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => switcher.windowSelect()
        });

        interactive.define({
            name: "application-window-select",
            doc: "Choose a window to switch to, from the focused application's windows.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => switcher.applicationWindowSelect()
        });

        interactive.define({
            name: "application-select",
            doc: "Choose an application to switch to, showing its most recently used window.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => switcher.applicationSelect()
        });

        interactive.define({
            name: "window-to-current-space-select",
            doc: "Choose a window, bring it to the current Space and screen, and switch to it.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => switcher.windowToCurrentSpaceSelect()
        });

        // The same choosers limited to the current Space: the Space shown on the screen that
        // has the focus. Each is bound to the Shift form of the key of the unlimited one, so
        // while that one's chooser is open, the Shift form moves its selection up instead.
        interactive.define({
            name: "window-select-menu-show",
            doc: "Show the menu of the window switcher's actions, with its Bindings option.",
            fn: () => switcher.menuShow()
        });

        interactive.define({
            name: "window-select-current-space",
            doc: "Choose a window to switch to, from the windows on the current Space.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => switcher.windowSelect({ currentSpace: true })
        });

        interactive.define({
            name: "application-window-select-current-space",
            doc: "Choose a window to switch to, from the focused application's windows on the current Space.",
            // Opens a chooser, so it waits for the command chooser to close first.
            runDelay: 0.05,
            fn: () => switcher.applicationWindowSelect(undefined, { currentSpace: true })
        });

        // Distinct from window-previous, which hs_window-gt provides: that one follows the
        // focus history it records itself, while this follows the switcher's order, which
        // also counts windows that are minimized or belong to a hidden application.
        interactive.define({
            name: "window-previous-select",
            doc: "Switch to the window used before this one, without showing a chooser.",
            fn: () => switcher.windowPreviousSelect()
        });

        interactive.define({
            name: "application-window-previous-select",
            doc: "Switch to the previously used window of the focused application.",
            fn: () => switcher.applicationWindowPreviousSelect()
        });

        interactive.define({
            name: "window-previous-select-current-space",
            doc: "Switch to the window used before this one on the current Space, without showing a chooser.",
            fn: () => switcher.windowPreviousSelect({ currentSpace: true })
        });

        // One command per application I move between often, each pressed twice to come
        // back: the second press goes to the most recently used window outside that
        // application. Matched on bundle identifier, so a renamed or localised application
        // is still found.
        //
        // An optional titlePattern, a RegExp, narrows it to that application's windows whose
        // title matches. When none does, the application's current window is used and an
        // alert says the pattern found nothing. For example:
        //   application("kitty-notes-select", "the kitty notes window",
        //               "net.kovidgoyal.kitty", /^notes/);
        const application = (name, title, bundleID, titlePattern) => interactive.define({
            name: name,
            doc: `Switch to ${title}, or back to the previous window when already there.`,
            fn: () => switcher.applicationByBundleSelect(bundleID, titlePattern)
        });

        application("emacs-select", "Emacs", "org.gnu.Emacs");
        application("kitty-select", "kitty", "net.kovidgoyal.kitty");
        application("chrome-select", "Google Chrome", "com.google.Chrome");
    },
    keys: [
        [["alt"], "e", "emacs-select"],
        [["alt"], "k", "kitty-select"],
        [["alt"], "c", "chrome-select"]
    ]
});

// Named window layouts, kept in ~/sync/roam/hs2/atelier.json. Rarely used, so no keys.
interactive.use("hs_atelier-gt", {
    commands: (interactive, atelier) => {
        // Each opens a prompt or a chooser, so each waits for the command chooser to close.
        // Save and update receive the window that had focus before the command chooser opened,
        // which hs.window.focusedWindow() no longer returns by the time they run.
        interactive.define({
            name: "atelier-save",
            doc: "Save the window layout of the current Space of each display under a name.",
            runDelay: 0.05,
            interactive: [{ name: "window", reader: interactive.readers.window.implicit }],
            fn: (window) => atelier.layoutSave(undefined, window)
        });

        interactive.define({
            name: "atelier-restore",
            doc: "Restore a saved window layout whose displays match the connected ones.",
            runDelay: 0.05,
            fn: () => atelier.layoutRestore()
        });

        interactive.define({
            name: "atelier-update",
            doc: "Replace a saved window layout with the current one, keeping edited title regular expressions.",
            runDelay: 0.05,
            interactive: [{ name: "window", reader: interactive.readers.window.implicit }],
            fn: (window) => atelier.layoutUpdate(undefined, window)
        });

        interactive.define({
            name: "atelier-delete",
            doc: "Delete a saved window layout.",
            runDelay: 0.05,
            fn: () => atelier.layoutDelete()
        });
    }
});

// Dictation. A port of the hs_whisperDictation spoon in ~/.hammerspoon, carrying over what
// dmg_load_whisper_dictation() set there.
//
// The recorder is the streaming one, which cuts the audio at pauses and hands each chunk
// over while you are still talking, and the transcriber is a local whisper.cpp server with
// the model already in memory. The Spoon starts that server itself when nothing answers on
// the port.
//
// This needs microphone permission, in System Settings → Privacy & Security → Microphone.
// Without it macOS does not refuse to record: it hands over samples replaced with zero and
// says nothing, so the only symptom would be that nothing is ever transcribed. The Spoon
// checks before recording and says so instead.
/**
 * A JavaScript string as an elisp string literal. Only the backslash and the double quote
 * need escaping. The literal reaches emacsclient as an argument, not through a shell.
 */
function elispStringQuote(text) {
    return `"${String(text).replace(/\\/g, "\\\\").replace(/"/g, "\\\"")}"`;
}

interactive.use("hs_whisper-gt", {
    config: {
        languages: ["en", "ja", "es"],
        recorder: "streaming",
        transcriber: "whisperserver",

        monitorUserActivity: true,
        pasteWithEmacsYank: true,

        // The streaming server is the LaunchAgent org.turingmachine.whisper-stream, on the
        // Spoon's default streamingUrl; see Spoons/hs_whisper-gt/readme.org.
        streamingSilenceThreshold: 3.0,
        streamingMinChunkDuration: 5.0,

        whisperserverCmd: `${hs.fs.homeDirectory()}/.emacs.d/modules/whisper-cli/build/bin/whisper-server`,
        whisperserverModelPath: "/usr/local/whisper/ggml-model.bin",
        // Makes the times of a timestamped dictation accurate. Fetched with whisper.cpp's
        // models/download-vad-model.sh; /usr/local/whisper belongs to root.
        whisperserverVadModelPath: `${hs.fs.homeDirectory()}/.emacs.d/modules/whisper-cli/models/ggml-silero-v6.2.0.bin`,

        // Each filter reads the transcription on stdin and writes the replacement to
        // stdout. The abbreviation is shown in the menu bar while that filter is active.
        filters: [
            {
                name: "clean", abbrev: "clr",
                cmd: `${hs.fs.homeDirectory()}/bin/llm/query-model.py filter ` +
                    `-p 'Correct the grammar and formatting of this text, only respond with the corrected text'`
            },
            {
                name: "list", abbrev: "lst",
                cmd: `${hs.fs.homeDirectory()}/bin/llm/query-model.py filter ` +
                    `-p 'Format this text as an org-mode checklist of items, only respond with the list of items, in plain text; do not add any text nor headers'`
            },
            {
                name: "Answer question", abbrev: "ans",
                cmd: `${hs.fs.homeDirectory()}/bin/llm/query-model.py answer`
            },
            {
                name: "chatGPT answer question", abbrev: "askChat",
                cmd: `${hs.fs.homeDirectory()}/bin/chatgpt-answer-question.py`
            },
            {
                name: "chatGPT clean", abbrev: "cleanChat",
                cmd: `${hs.fs.homeDirectory()}/bin/chatgpt-filter.py ` +
                    `'Correct the grammar and formatting of this text, only respond with the corrected text'`
            }
        ],

        // A processor takes a dictation started with whisper-transcribe-to-processor-toggle
        // instead of it being pasted. The first one is used until another is chosen. This
        // one runs the command it names: a phrase from voiceCommands.PHRASES, such as "volume up", or
        // any command's name spoken as words, such as "window next screen".
        processors: [
            {
                name: "Hammerspoon command", abbrev: "cmd",
                fn: (text) => voiceCommands.voiceCommandRun(interactive, text)
            },
            {
                // Brings Emacs forward, with the frame used last, and then calls
                // (dmg-voice-process "the transcription"), defined in dmg-whisper.org.
                name: "emacs", abbrev: "emacs",
                fn: async (text) => {
                    const emacs = hs.spoons["hs_emacs-gt"];
                    await emacs.focus();
                    const ok = await emacs.execute(`(dmg-voice-process ${elispStringQuote(text)})`);
                    if (!ok) throw new Error("emacsclient failed; the console has its error");
                }
            }
        ]
    },
    commands: (interactive, whisper) => {
        // Dictating into whatever has focus is the ordinary case, so it gets the plain
        // name. The clipboard one says in its name that it goes somewhere else.
        interactive.define({
            name: "whisper-transcribe-toggle",
            doc: "Start dictating, or stop and paste what was said where the cursor is.",
            fn: () => whisper.transcribeToggle(true)
        });

        interactive.define({
            name: "whisper-transcribe-to-clipboard-toggle",
            doc: "Start dictating, or stop and copy what was said to the clipboard.",
            fn: () => whisper.transcribeToggle()
        });

        interactive.define({
            name: "whisper-transcribe-to-processor-toggle",
            doc: "Start dictating, or stop and hand what was said to the selected processor, " +
                "which by default runs it as a Hammerspoon command.",
            fn: () => whisper.transcribeToProcessorToggle()
        });

        // Japanese is translated often enough to deserve its own command. The language and
        // output selected in the Spoon's menu are left as they were.
        interactive.define({
            name: "whisper-translate-from-japanese-toggle",
            doc: "Start dictating in Japanese, or stop and paste the English translation.",
            fn: () => whisper.transcribeToggle(true, { lang: "ja", translate: true })
        });

        interactive.define({
            name: "whisper-transcribe-timestamped-toggle",
            doc: "Start dictating, or stop and paste what was said, with the time each " +
                "segment was said before it. Long pauses are dropped.",
            fn: () => whisper.transcribeTimestampedToggle(true)
        });

        interactive.define({
            name: "whisper-transcribe-abort",
            doc: "Abandon the dictation in progress, leaving the clipboard alone.",
            fn: () => whisper.transcribeAbort()
        });

        // These four open a chooser, so they wait for the command chooser to close first.
        // Created while that one is still closing, their own chooser does not hold the key
        // window and the next thing to draw takes it away.
        interactive.define({
            name: "whisper-transcribe-again",
            doc: "Transcribe a recent recording again, to try another language or transcriber.",
            runDelay: 0.05,
            fn: () => whisper.transcribeAgain()
        });

        interactive.define({
            name: "whisper-language-select",
            doc: "Choose which language to transcribe as.",
            runDelay: 0.05,
            fn: () => whisper.languageSelect()
        });

        interactive.define({
            name: "whisper-filter-select",
            doc: "Choose what to pass the transcription through before it reaches the clipboard.",
            runDelay: 0.05,
            fn: () => whisper.filterSelect()
        });

        interactive.define({
            name: "whisper-processor-select",
            doc: "Choose which processor whisper-transcribe-to-processor-toggle hands its text to.",
            runDelay: 0.05,
            fn: () => whisper.processorSelect()
        });

        // The streaming recorder's chunking. Each prompt opens showing the value now, and
        // the change applies from the next dictation until the configuration is reloaded.
        interactive.define({
            name: "whisper-silence-threshold-set",
            doc: "Set how many seconds of silence end a chunk of a dictation.",
            interactive: [{
                name: "seconds of silence (0.5-30)",
                reader: interactive.readers.number.ranged({
                    min: 0.5,
                    max: 30,
                    current: () => whisper.config.streamingSilenceThreshold
                })
            }],
            fn: (seconds) => whisper.silenceThresholdSet(seconds)
        });

        interactive.define({
            name: "whisper-min-chunk-duration-set",
            doc: "Set the shortest a chunk of a dictation can be, in seconds; a pause before " +
                "then does not end it.",
            interactive: [{
                name: "shortest chunk in seconds",
                reader: interactive.readers.number.ranged({
                    min: 0,
                    max: whisper.config.streamingMaxChunkDuration,
                    current: () => whisper.config.streamingMinChunkDuration
                })
            }],
            fn: (seconds) => whisper.minChunkDurationSet(seconds)
        });

        interactive.define({
            name: "whisper-language-next",
            doc: "Move to the next configured transcription language.",
            fn: () => whisper.languageNext()
        });

        interactive.define({
            name: "whisper-diagnose",
            doc: "Print to the console what the dictation Spoon is doing and what it is using.",
            fn: () => whisper.diagnose()
        });

        interactive.define({
            name: "whisper-debug-enable",
            doc: "Log every step of a dictation. Follow with whisper-server-restart to " +
                "make the streaming server verbose too.",
            fn: () => whisper.debugSet(true)
        });

        interactive.define({
            name: "whisper-debug-disable",
            doc: "Stop logging every step of a dictation.",
            fn: () => whisper.debugSet(false)
        });

        interactive.define({
            name: "whisper-server-restart",
            doc: "Restart the streaming recorder's Python server, to pick up a changed " +
                "microphone or to recover one that has got stuck.",
            fn: () => whisper.serverRestart()
        });

        interactive.define({
            name: "whisper-recordings-prune",
            doc: "Delete all but the most recent recordings.",
            fn: () => whisper.recordingsPrune()
        });
    },
    // The two chooser chords are the ones the version 1 configuration used for this Spoon,
    // so they have to be given up there first: a hotkey is registered system-wide, and with
    // both running whichever registered first wins. Comment out
    // dmg_load_whisper_dictation() in dmg-functions.lua.
    keys: [
        [["cmd", "ctrl"], "return", "whisper-transcribe-toggle"],
        [["cmd", "ctrl", "alt"], "return", "whisper-transcribe-to-clipboard-toggle"],
        [["cmd", "ctrl", "alt", "shift"], "return", "whisper-transcribe-to-processor-toggle"],
        [["cmd", "ctrl", "alt"], ";", "whisper-language-select"],
        [["cmd", "ctrl", "alt"], "f", "whisper-filter-select"]
    ]
});

// The active Kanata layer, shown on every screen while it is not the base layer. A port of
// the hs_kanata Spoon in ~/.hammerspoon, loaded there by dmg_load_kanata() in
// dmg-functions.lua.
//
// Kanata sends its messages to every client connected, so with both versions running the
// layer name is drawn twice, once by each. Comment out the "kanata" section of
// ~/.hammerspoon/init.lua to leave it to this one.
interactive.use("hs_kanata-gt", {
    // The Spoon needs hs.socket, which the released build does not have yet. My older builds
    // have a different hs.socket module, and the Spoon fails in start() on them. Only the
    // current module has createUDP(), so the test checks for that function rather than for
    // the module.
    when: () => typeof hs.socket?.createUDP === "function",
    config: {
        // The home row modifiers of the test layer in kanata.kbd, held to give the modifier.
        layerDetails: {
            test: [
                "C        jf",
                "M        kd",
                "Opt      sl",
                "Sh       a;",
                "C-M-Opt  mc"
            ]
        },
        // Carried over from dmg_load_kanata(). The alert repeats what the Spoon already
        // draws, and MessagePush "hello" is the test message my kanata.kbd pushes.
        callbacks: {
            LayerChange: (msg) => {
                if (msg.new !== "base") hs.ui.alert(`Kanata layer: ${msg.new ?? "?"}`).duration(2).show();
            },
            MessagePush: (msg) => {
                const payload = Array.isArray(msg.message) ? msg.message[0] : msg.message;
                if (payload === "hello") hs.ui.alert("hello world").duration(2).show();
            }
        }
    },
    commands: (interactive, kanata) => {
        interactive.define({
            name: "kanata-connection-restart",
            doc: "Disconnect from Kanata and connect again.",
            fn: () => kanata.connectionRestart()
        });

        interactive.define({
            name: "kanata-connection-close",
            doc: "Disconnect from Kanata, and stop trying to reconnect until kanata-connection-open.",
            fn: () => kanata.connectionClose()
        });

        interactive.define({
            name: "kanata-connection-open",
            doc: "Connect to Kanata, retrying for up to five minutes until it answers.",
            fn: () => kanata.connectionOpen()
        });

        interactive.define({
            name: "kanata-status-show",
            doc: "Show whether Hammerspoon 2 is connected to Kanata, and the active layer.",
            fn: () => kanata.statusShow()
        });
    }
});

// Extends the desktop to the iPad mini with Sidecar, ten seconds after it is plugged in by
// USB. The Spoon names its function displayExtend(); the command is prefixed with ipadmini
// rather than sidecar because the command is about the iPad, not about Sidecar.
interactive.use("hs_sidecar-gt", {
    config: {
        ipadName: "iPad mini",
        usbSerialNumber: "00008110001438820A78801E"
    },
    commands: (interactive, sidecar) => {
        interactive.define({
            name: "ipadmini-display-extend",
            doc: "Extend the desktop to the iPad mini now, with Sidecar.",
            fn: () => sidecar.displayExtend()
        });
    }
});

// Spoons from other people's repositories.
//
// Each is installed from the commit whose code was reviewed, and its installed copy in
// Spoons/<name> is not committed here: Spoons/.gitignore lists it. So it is installed on the
// first load on each machine, from that commit, and loaded when the download finishes, a few
// seconds after the rest of the configuration. Pinning the commit means hs.spoons.update()
// never replaces it with code that has not been reviewed. A copy installed from another commit
// is still loaded, with a warning, rather than replaced.
//
// To move to a newer commit, review the new code, then delete Spoons/<name> and change the
// commit here.
function externalSpoonUse(name, source, commit, spec) {
    const installed = hs.spoons.installed().find((s) => s.name === name);
    if (installed) {
        if (installed.commit !== commit) {
            console.warn(`[init] ${name} is installed from ${installed.commit}, not the reviewed ${commit}`);
        }
        return interactive.use(name, spec);
    }
    console.log(`[init] installing ${name} from ${source} at ${commit}`);
    hs.spoons.install(name, { source: source, ref: commit })
        .then(() => interactive.use(name, spec))
        .catch((e) => console.error(`[init] installing ${name} from ${source} failed: ${e.code} ${e.message}`));
    return null;
}

// Presentify, from github.com/blagerweij/Spoons2, by Barry Lagerweij, under the Apache 2.0
// licence. Reviewed at commit 1303e65, which places its canvases with y = 0 at the top of the
// screen, as Hammerspoon 2 does since #454. No hotkeys are passed: its defaults,
// ctrl-A, ctrl-S and ctrl-L, would take those keys from Emacs and the terminal.
//
// While drawing it takes every left and right click outside the menu bar, and the keys
// Escape, F, L, R, O, 1-6, + and -. A right click opens its menu of tools, colours and
// thicknesses, which is also shown as an item in the menu bar. That item exists only while
// drawing, and cannot be turned off: Presentify has no setting for it. Escape stops drawing
// and clears it.
//
// Disabled on 2026-11-30. Hammerspoon 2 renamed HSEventTapEvent.type to code (befd7415), and
// Presentify's mouse watcher reads event.type, which is now undefined, so it no longer draws.
// Its latest version still reads type. hammer2spoons-kux checks again on 2026-12-10.
// externalSpoonUse("Presentify", "blagerweij/Spoons2", "1303e65956c5af8bd84c44a4212631aa41fbed93", {
//     commands: (interactive, presentify) => {
//         interactive.define({
//             name: "screen-draw",
//             doc: "Start or stop drawing on the screen. While drawing, F, L, R and O choose the tool, 1-6 the colour, and Escape stops.",
//             fn: () => presentify.bindings.draw.pressed()
//         });
//     }
// });

interactive.define({
    name: "keyboard-paste-simulate",
    doc: "Send cmd-v to the focused application.",
    fn: () => hs.eventtap.keyStroke(["cmd"], "v")
});

// Starting the screensaver locks the screen because this machine's screen-lock delay is
// immediate (`sysadminctl -screenLock status`); with a delay set it would only blank the
// screen. Hammerspoon 2 has no hs.caffeinate, and macOS 26 no longer ships the CGSession
// binary the older recipes used.
interactive.define({
    name: "screen-lock",
    doc: "Lock the screen.",
    fn: () => shellRunLogging("screen-lock", "/usr/bin/open -a ScreenSaverEngine")
});

// The scroll wheel.
//
// macOS keeps one scroll direction for every pointing device — NSGlobalDomain's
// com.apple.swipescrolldirection — so a mouse and a trackpad cannot disagree about it.
// It appears under both Trackpad and Mouse in System Settings, but both checkboxes write
// the same value. Setting it from a script is no use either: the preference is written,
// and nothing re-reads it until the next login, whatever notification is posted alongside.
// The Hammerspoon 1 configuration drove the checkbox by UI scripting instead, which broke
// when System Preferences became System Settings.
//
// So the setting is left alone and UnnaturalScrollWheels is switched on and off instead.
// It intercepts scroll events and inverts a physical wheel only, leaving the trackpad
// alone, which is the thing macOS itself cannot do. It has no command line, URL scheme or
// hotkey, so running it is the only switch there is.
const SCROLL_INVERTER = "UnnaturalScrollWheels";
const SCROLL_INVERTER_APP = `/Applications/${SCROLL_INVERTER}.app`;

interactive.define({
    name: "mouse-direction-toggle",
    doc: "Invert the mouse's scroll wheel, or stop inverting it. The trackpad is unaffected.",
    fn: () => {
        // Matched by name rather than by bundle ID, which is not documented anywhere the
        // configuration can see without the application installed.
        const running = hs.application.matchingName(SCROLL_INVERTER);
        if (running) {
            running.kill();
            hs.ui.alert("Mouse wheel: as macOS sends it").duration(2).show();
            return false;
        }

        if (!hs.fs.exists(SCROLL_INVERTER_APP)) {
            hs.ui.alert(`${SCROLL_INVERTER} is not installed\nbrew install --cask unnaturalscrollwheels`)
                .duration(4).show();
            return null;
        }

        shellRunLogging("mouse-direction-toggle",
            `/usr/bin/open -a ${JSON.stringify(SCROLL_INVERTER_APP)}`);
        hs.ui.alert("Mouse wheel: inverted").duration(2).show();
        return true;
    }
});

// Hammerspoon 2 itself.
//
// hs.openConsole() and hs.closeConsole() are one-way, and the application reports no
// console state, so the toggle asks the window list instead: the console is Hammerspoon
// 2's own window titled "Console". Reading it that way also stays right when the window
// was opened or closed from the menu bar rather than from here.
interactive.define({
    name: "hammerspoon-reload",
    doc: "Reload the Hammerspoon 2 configuration.",
    fn: () => hs.reload()
});

interactive.define({
    name: "hammerspoon-console-toggle",
    doc: "Open the Hammerspoon 2 console, or close it when it is already open.",
    fn: () => {
        const app = hs.application.matchingBundleID("net.tenshu.Hammerspoon-2");
        const open = app ? app.allWindows.some((w) => w.title === "Console") : false;
        if (open) {
            hs.closeConsole();
        } else {
            hs.openConsole();
        }
        return !open;
    }
});

// Hotkeys are registered system-wide, so anything bound here would fight a chord that
// Hammerspoon 1 binds while both are running. The three below are safe: version 1 takes
// only alt-tab and alt-b of the bare Option chords, in all_windows and
// first_window_per_app. Check dmg-functions.lua before adding another.
interactive.keysSet([
    [["cmd", "ctrl", "alt"], "x", "commands-execute"],
    [["cmd", "ctrl", "alt"], "r", "hammerspoon-reload"],
    [["cmd", "ctrl", "alt"], "c", "hammerspoon-console-toggle"],

    // alt-0 attaches the focused window to a number key; alt-1 to alt-9 then focus the
    // windows attached to them. Bound by hs_window-gt as they are attached.
    [["alt"], "0", "key-to-window-attach"],

    // The keypad's Enter key, alone, runs oniwaban's voice command in Emacs. Taken from every
    // application, so it no longer types a return anywhere while Hammerspoon 2 is running.
    [[], "padenter", "emacs-oniwaban-voice-execute"],

    // The window switcher. alt-b and alt-tab are swapped from the version 1 configuration,
    // where alt-tab chose from every window and alt-b one window per application. Each Shift
    // form is the same chooser limited to the current Space, and moves the selection up while
    // the unshifted chooser is open.
    [["alt"], "b", "window-select"],
    [["alt", "shift"], "b", "window-select-current-space"],
    [["alt"], "`", "application-window-select"],
    [["alt", "shift"], "`", "application-window-select-current-space"],
    [["ctrl", "cmd"], "p", "window-previous-select"],
    [["ctrl", "cmd", "shift"], "p", "window-previous-select-current-space"],
    [["ctrl", "alt"], "b", "window-to-current-space-select"],
    [["ctrl", "alt", "cmd"], "b", "window-select-menu-show"],
    [["alt"], "tab", "application-select"],
    [["alt"], "m", "window-maximize"],
    [["alt"], "v", "window-vertical-maximize"],
    // alt-t in the version 1 configuration too.
    [["alt"], "t", "time-show"]
]);

interactive.use.report();

console.log("Finished loading-------------------------");

// The last thing the configuration does, so seeing it means everything above it ran. A
// reload that fails part way through leaves no alert rather than a misleading one.
hs.ui.alert("Hammerspoon 2 configuration loaded").duration(2).show();

