; Explorer integration for Vapisa PDF Tools.
;
; Tauri's NSIS installer template includes this file and runs the macros
; below at fixed points (bundle.windows.nsis.installerHooks in
; tauri.windows.conf.json). Everything is written under HKEY_CURRENT_USER,
; so no administrator rights are needed.
;
; Available here, defined by Tauri's template:
;   $INSTDIR           folder the app is installed in
;   ${PRODUCTNAME}     "Vapisa PDF Tools"
;   ${MAINBINARYNAME}  "vapisa-pdf-tools" (the .exe name without extension)
;   $UpdateMode        1 while the updater replaces an installed version
;
; NSIS notes: "$\"" is an escaped double quote inside a string, and "%1" is
; replaced by Explorer with the path of the clicked file.

; Our names in the registry. Prefixed so they cannot clash with other apps.
!define VAPISA_VERB_OPEN "VapisaPDFTools.Open"
!define VAPISA_VERB_MERGE "VapisaPDFTools.Merge"
!define VAPISA_VERB_IMAGES "VapisaPDFTools.ImagesToPdf"
!define VAPISA_PROGID "VapisaPDFTools.pdf"

; SystemFileAssociations\<ext>\shell adds a right-click item for a file type
; no matter which program is the default for it.
!define VAPISA_SFA "Software\Classes\SystemFileAssociations"

; Adds one right-click item. EXT: ".pdf"; VERB: registry name of the item;
; LABEL: text shown in the menu; FLAG: argument passed to the app.
!macro VAPISA_ADD_MENU_ITEM EXT VERB LABEL FLAG
  WriteRegStr HKCU "${VAPISA_SFA}\${EXT}\shell\${VERB}" "" "${LABEL}"
  WriteRegStr HKCU "${VAPISA_SFA}\${EXT}\shell\${VERB}" "Icon" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  ; Without this Explorer hides the item when more than 15 files are selected.
  WriteRegStr HKCU "${VAPISA_SFA}\${EXT}\shell\${VERB}" "MultiSelectModel" "Player"
  WriteRegStr HKCU "${VAPISA_SFA}\${EXT}\shell\${VERB}\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" ${FLAG} $\"%1$\""
!macroend

!macro VAPISA_REMOVE_MENU_ITEM EXT VERB
  DeleteRegKey HKCU "${VAPISA_SFA}\${EXT}\shell\${VERB}"
!macroend

; Tells Explorer that file associations changed, so the menu items appear
; (or disappear) without signing out. 0x08000000 = SHCNE_ASSOCCHANGED.
!macro VAPISA_REFRESH_EXPLORER
  System::Call "shell32::SHChangeNotify(i 0x08000000, i 0, p 0, p 0)"
!macroend

; Runs at the end of installation, and again on every update.
!macro NSIS_HOOK_POSTINSTALL
  ; --- Right-click menu ---
  !insertmacro VAPISA_ADD_MENU_ITEM ".pdf" "${VAPISA_VERB_OPEN}" "Open in Vapisa PDF Tools" "--open"
  !insertmacro VAPISA_ADD_MENU_ITEM ".pdf" "${VAPISA_VERB_MERGE}" "Merge into PDF" "--merge"
  !insertmacro VAPISA_ADD_MENU_ITEM ".jpg" "${VAPISA_VERB_IMAGES}" "Images to PDF" "--merge"
  !insertmacro VAPISA_ADD_MENU_ITEM ".jpeg" "${VAPISA_VERB_IMAGES}" "Images to PDF" "--merge"
  !insertmacro VAPISA_ADD_MENU_ITEM ".png" "${VAPISA_VERB_IMAGES}" "Images to PDF" "--merge"

  ; --- "Open with" for .pdf ---
  ; The app is offered in "Open with" but does not make itself the default
  ; PDF program. That is why this is done here and not with Tauri's
  ; fileAssociations setting, which overwrites the default handler of the
  ; extension.
  WriteRegStr HKCU "Software\Classes\${VAPISA_PROGID}" "" "PDF Document"
  WriteRegStr HKCU "Software\Classes\${VAPISA_PROGID}\DefaultIcon" "" "$INSTDIR\${MAINBINARYNAME}.exe,0"
  WriteRegStr HKCU "Software\Classes\${VAPISA_PROGID}\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""
  WriteRegStr HKCU "Software\Classes\.pdf\OpenWithProgids" "${VAPISA_PROGID}" ""
  ; The name and file types Windows shows for the .exe in "Open with".
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe" "FriendlyAppName" "${PRODUCTNAME}"
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\SupportedTypes" ".pdf" ""
  WriteRegStr HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe\shell\open\command" "" "$\"$INSTDIR\${MAINBINARYNAME}.exe$\" $\"%1$\""

  ; --- "Send to" ---
  ; Send to passes all selected files to one start of the app, without a
  ; flag. $SENDTO is the current user's SendTo folder.
  CreateShortcut "$SENDTO\${PRODUCTNAME}.lnk" "$INSTDIR\${MAINBINARYNAME}.exe"

  !insertmacro VAPISA_REFRESH_EXPLORER
!macroend

; Runs at the end of uninstallation. The updater also runs the uninstaller
; of the old version ($UpdateMode = 1); in that case everything is kept,
; because the new version is installed right after.
!macro NSIS_HOOK_POSTUNINSTALL
  ${If} $UpdateMode <> 1
    !insertmacro VAPISA_REMOVE_MENU_ITEM ".pdf" "${VAPISA_VERB_OPEN}"
    !insertmacro VAPISA_REMOVE_MENU_ITEM ".pdf" "${VAPISA_VERB_MERGE}"
    !insertmacro VAPISA_REMOVE_MENU_ITEM ".jpg" "${VAPISA_VERB_IMAGES}"
    !insertmacro VAPISA_REMOVE_MENU_ITEM ".jpeg" "${VAPISA_VERB_IMAGES}"
    !insertmacro VAPISA_REMOVE_MENU_ITEM ".png" "${VAPISA_VERB_IMAGES}"

    DeleteRegValue HKCU "Software\Classes\.pdf\OpenWithProgids" "${VAPISA_PROGID}"
    DeleteRegKey HKCU "Software\Classes\${VAPISA_PROGID}"
    DeleteRegKey HKCU "Software\Classes\Applications\${MAINBINARYNAME}.exe"

    Delete "$SENDTO\${PRODUCTNAME}.lnk"

    !insertmacro VAPISA_REFRESH_EXPLORER
  ${EndIf}
!macroend
