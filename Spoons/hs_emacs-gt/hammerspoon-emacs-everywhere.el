;;; hammerspoon-emacs-everywhere.el --- edit any text field in Emacs, through Hammerspoon 2  -*- lexical-binding: t; -*-

;; Copyright (C) 2021-26 Daniel M. German <dmg@turingmachine.org>
;; Copyright (C) 2021 Jeremy Friesen <emacs@jeremyfriesen.com>

;; Author: Daniel M. German <dmg@turingmachine.org>
;;         Jeremy Friesen <emacs@jeremyfriesen.com>
;; Maintainer: Daniel M. German <dmg@turingmachine.org>
;; Keywords: hammerspoon, os x
;; Homepage: https://github.com/dmgerman/editWithEmacs.spoon

;; GNU Emacs is free software: you can redistribute it and/or modify
;; it under the terms of the GNU General Public License as published by
;; the Free Software Foundation, either version 3 of the License, or
;; (at your option) any later version.

;;; Commentary:

;; The Emacs side of editing a text field from another application, which the
;; hs_emacs-gt Spoon starts.  It was the editWithEmacs Spoon in Hammerspoon 1.
;;
;; The editing itself is done by emacs-everywhere.  This file adds Hammerspoon
;; to it as a "system", the way it already knows X11, Wayland and Windows:
;;
;;   1. The Spoon writes the focused window's identifier, frame, application
;;      and title to `hammerspoon-emacs-everywhere-info-file', puts the text
;;      on the pasteboard, and runs (emacs-everywhere).
;;   2. `hammerspoon-emacs-everywhere-app-info' reads that file, so that
;;      emacs-everywhere does not ask macOS for the window itself.
;;   3. C-c C-c runs `hammerspoon-emacs-everywhere-finish', which puts the text
;;      on the pasteboard and asks the Spoon to paste it into that window.
;;   4. Any other way of ending, such as C-c C-k, runs the :focus-command,
;;      which brings the window forward and pastes nothing.
;;
;; It needs the dmgerman fork of emacs-everywhere, whose hooks let a system be
;; added from outside the package.  To set it up:
;;
;;   (use-package emacs-everywhere
;;     :config
;;     (require 'hammerspoon-emacs-everywhere)
;;     (hammerspoon-emacs-everywhere-setup))

;;; Code:

(require 'hammerspoon)

;; emacs-everywhere is loaded by the Emacs configuration, not by this file.
(defvar emacs-everywhere-mode)
(defvar emacs-everywhere-mode-map)
(defvar emacs-everywhere-current-app)
(defvar emacs-everywhere--contents)
(defvar emacs-everywhere-system-configs)
(defvar emacs-everywhere--system-configured)
(defvar emacs-everywhere-init-hooks)
(declare-function emacs-everywhere-mode "emacs-everywhere")
(declare-function emacs-everywhere-app-id "emacs-everywhere")
(declare-function make-emacs-everywhere-app "emacs-everywhere")
(declare-function emacs-everywhere--system-compositor "emacs-everywhere")
(declare-function server-buffer-done "server")

(defcustom hammerspoon-emacs-everywhere-info-file "/tmp/emacs-everywhere.txt"
  "File in which the Spoon describes the window being edited.
It must be the same as the Spoon's `config.editing.infoFile'."
  :type 'file
  :group 'hammerspoon)

(defun hammerspoon-emacs-everywhere-app-info ()
  "Return an `emacs-everywhere-app' built from the file Hammerspoon wrote.
The file holds one line: id||x||y||w||h||application||title."
  (let ((file hammerspoon-emacs-everywhere-info-file))
    (unless (file-exists-p file)
      (error "emacs-everywhere: %s not found — Hammerspoon did not write window info" file))
    (let* ((raw (with-temp-buffer
                  (insert-file-contents file)
                  (string-trim (buffer-string))))
           (parts (split-string raw (regexp-quote "||") t)))
      (unless (>= (length parts) 6)
        (error "emacs-everywhere: malformed window info: %S" raw))
      (let ((win-id (nth 0 parts))
            (x      (string-to-number (nth 1 parts)))
            (y      (string-to-number (nth 2 parts)))
            (w      (string-to-number (nth 3 parts)))
            (h      (string-to-number (nth 4 parts)))
            (app    (nth 5 parts))
            ;; A title may itself contain "||".
            (title  (string-join (nthcdr 6 parts) "||")))
        (message "emacs-everywhere: editing \"%s\" in %s (window %s)" title app win-id)
        (make-emacs-everywhere-app
         :id       win-id
         :class    app
         :title    title
         :geometry (list x y w h))))))

(defun hammerspoon-emacs-everywhere-finish ()
  "Send the buffer back to the window it came from and close the frame.
The text goes through the pasteboard, and Hammerspoon pastes it.  When the
text is unchanged, nothing is pasted."
  (interactive)
  (unless emacs-everywhere-mode
    (error "emacs-everywhere-mode is not active in this buffer"))
  (let* ((text (buffer-string))
         (window-id (emacs-everywhere-app-id emacs-everywhere-current-app)))
    (unless (equal text emacs-everywhere--contents)
      (kill-new text)
      (gui-select-text text)
      (hammerspoon-do
       (hammerspoon--spoon-call (format "endEditing(%s, false)" window-id))))
    (set-buffer-modified-p nil)
    (emacs-everywhere-mode -1)
    (server-buffer-done (current-buffer))))

(defun hammerspoon-emacs-everywhere-compositor (result)
  "Return RESULT, emacs-everywhere's guess at the system.
When the guess is macOS, which emacs-everywhere calls quartz, return
Hammerspoon instead."
  (if (eq (car result) 'quartz)
      '(hammerspoon . nil)
    result))

(defun hammerspoon-emacs-everywhere-focus-command ()
  "Return the `:focus-command' for emacs-everywhere's hammerspoon system.
It brings the window editing began in to the front, and pastes nothing.
emacs-everywhere runs it when editing ends any way other than through
`hammerspoon-emacs-everywhere-finish', such as an abort, so it must not
paste.  emacs-everywhere replaces %w with the window's identifier.

emacs-everywhere runs the command with no standard input, and the client
reads its JavaScript only from there, so the command is a shell that pipes
the JavaScript in."
  (let ((javascript (hammerspoon--spoon-call "windowById(%w)?.focus()")))
    (list "/bin/sh" "-c"
          (format "printf '%%s\\n' %s | %s --no-prompt"
                  (shell-quote-argument javascript)
                  (shell-quote-argument (executable-find hammerspoon-binary))))))

(defun hammerspoon-emacs-everywhere-setup ()
  "Make emacs-everywhere use Hammerspoon on macOS.
Call it after emacs-everywhere is loaded.  Calling it again replaces the
earlier setup rather than adding to it.

It does four things:

1. Adds Hammerspoon to `emacs-everywhere-system-configs'.
2. Makes emacs-everywhere detect macOS as Hammerspoon rather than as quartz.
3. Inserts the text with `yank'.  The Spoon has already put it on the
   pasteboard, so emacs-everywhere's own way of reading the selection,
   through osascript, is not needed.
4. Binds C-c C-c to `hammerspoon-emacs-everywhere-finish'."
  (setq emacs-everywhere-system-configs
        (append (seq-remove (lambda (system) (eq (car system) 'hammerspoon))
                            emacs-everywhere-system-configs)
                (list (list 'hammerspoon
                            :info-function #'hammerspoon-emacs-everywhere-app-info
                            :focus-command (hammerspoon-emacs-everywhere-focus-command)))))
  (advice-add 'emacs-everywhere--system-compositor
              :filter-return #'hammerspoon-emacs-everywhere-compositor)
  ;; emacs-everywhere caches the system it detected; this makes it detect again.
  (setq emacs-everywhere--system-configured nil)
  (setq emacs-everywhere-init-hooks
        (mapcar (lambda (hook)
                  (if (eq hook 'emacs-everywhere-insert-selection) 'yank hook))
                emacs-everywhere-init-hooks))
  (define-key emacs-everywhere-mode-map (kbd "C-c C-c")
              #'hammerspoon-emacs-everywhere-finish))

(provide 'hammerspoon-emacs-everywhere)
;;; hammerspoon-emacs-everywhere.el ends here
