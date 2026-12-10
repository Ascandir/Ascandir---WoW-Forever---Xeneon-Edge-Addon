; Ascandir Xeneon Edge – Installer (NSIS, ohne Adminrechte)
Unicode true
ManifestDPIAware true
RequestExecutionLevel user
SetCompressor /SOLID lzma

!ifndef VERSION
  !define VERSION "3.0.0"
!endif
!define APPNAME "Ascandir Xeneon Edge"
!define EXE "AscandirXeneonEdge.exe"
!define UNINSTKEY "Software\Microsoft\Windows\CurrentVersion\Uninstall\AscandirXeneonEdge"
!define ROOT ".."

Name "${APPNAME}"
OutFile "${ROOT}\dist\AscandirXeneonEdge-Setup.exe"
InstallDir "$LOCALAPPDATA\Programs\${APPNAME}"
InstallDirRegKey HKCU "Software\Ascandir\XeneonEdge" "InstallDir"
BrandingText "${APPNAME} ${VERSION}"
VIProductVersion "${VERSION}.0"
VIAddVersionKey "ProductName" "${APPNAME}"
VIAddVersionKey "FileDescription" "Installer für ${APPNAME}"
VIAddVersionKey "FileVersion" "${VERSION}"
VIAddVersionKey "CompanyName" "Ascandir"
VIAddVersionKey "LegalCopyright" "Ascandir"

!include "MUI2.nsh"
!include "LogicLib.nsh"
!include "FileFunc.nsh"

!define MUI_ICON "${ROOT}\companion\app.ico"
!define MUI_UNICON "${ROOT}\companion\app.ico"
!define MUI_ABORTWARNING
!define MUI_WELCOMEPAGE_TITLE "${APPNAME} ${VERSION}"
!define MUI_WELCOMEPAGE_TEXT "Dieser Assistent installiert die Begleit-App für die WoW-Forever-Widgets auf deiner Corsair Xeneon Edge.$\r$\n$\r$\nDazu gehören:$\r$\n  • die Begleit-App (klein, läuft im Infobereich der Taskleiste)$\r$\n  • das Ingame-Addon für WoW Forever$\r$\n  • das Widget „WoW Forever“ für iCUE (Charakter, Taschen, Karte, Damage-Meter oder Quests – einstellbar)$\r$\n$\r$\nAdminrechte sind nicht nötig."

Var WowDir

!insertmacro MUI_PAGE_WELCOME
!insertmacro MUI_PAGE_COMPONENTS
!insertmacro MUI_PAGE_DIRECTORY
!define MUI_PAGE_CUSTOMFUNCTION_PRE WowPagePre
!define MUI_DIRECTORYPAGE_VARIABLE $WowDir
!define MUI_DIRECTORYPAGE_TEXT_TOP "Wähle den Ordner $\"_forever_$\" deiner WoW-Installation. Das Addon wird nach Interface\AddOns kopiert."
!define MUI_DIRECTORYPAGE_TEXT_DESTINATION "WoW-Forever-Ordner"
!define MUI_PAGE_HEADER_TEXT "WoW-Ordner"
!define MUI_PAGE_HEADER_SUBTEXT "Wohin soll das Ingame-Addon?"
!insertmacro MUI_PAGE_DIRECTORY
!insertmacro MUI_PAGE_INSTFILES
!define MUI_FINISHPAGE_RUN "$INSTDIR\${EXE}"
!define MUI_FINISHPAGE_RUN_TEXT "Begleit-App jetzt starten"
!define MUI_FINISHPAGE_SHOWREADME ""
!define MUI_FINISHPAGE_SHOWREADME_TEXT "Widget in iCUE importieren"
!define MUI_FINISHPAGE_SHOWREADME_FUNCTION ImportWidgets
!insertmacro MUI_PAGE_FINISH

!insertmacro MUI_UNPAGE_CONFIRM
!insertmacro MUI_UNPAGE_INSTFILES

!insertmacro MUI_LANGUAGE "German"

; ------------------------------------------------------------ Teile
Section "Begleit-App (erforderlich)" SecApp
  SectionIn RO
  ; laufende Version beenden, damit die Dateien ersetzt werden können
  nsExec::Exec 'taskkill /IM ${EXE} /F'
  Sleep 300
  SetOutPath "$INSTDIR"
  File "${ROOT}\build\app\${EXE}"
  File "${ROOT}\build\app\${EXE}.config"
  File "${ROOT}\companion\app.ico"
  SetOutPath "$INSTDIR\widget"
  File /r "${ROOT}\build\app\widget\*.*"
  RMDir /r "$INSTDIR\icue"
  SetOutPath "$INSTDIR\icue"
  File "${ROOT}\dist\WoW Forever.icuewidget"
  SetOutPath "$INSTDIR\addon\Ascandir_XeneonEdge"
  File "${ROOT}\addon\Ascandir_XeneonEdge\*.*"
  SetOutPath "$INSTDIR"

  CreateDirectory "$SMPROGRAMS\${APPNAME}"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\${APPNAME}.lnk" "$INSTDIR\${EXE}" "" "$INSTDIR\app.ico"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Widget für iCUE.lnk" "$INSTDIR\icue"
  CreateShortcut "$SMPROGRAMS\${APPNAME}\Deinstallieren.lnk" "$INSTDIR\uninstall.exe"

  WriteUninstaller "$INSTDIR\uninstall.exe"
  WriteRegStr HKCU "Software\Ascandir\XeneonEdge" "InstallDir" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayName" "${APPNAME}"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayVersion" "${VERSION}"
  WriteRegStr HKCU "${UNINSTKEY}" "Publisher" "Ascandir"
  WriteRegStr HKCU "${UNINSTKEY}" "DisplayIcon" "$INSTDIR\app.ico"
  WriteRegStr HKCU "${UNINSTKEY}" "InstallLocation" "$INSTDIR"
  WriteRegStr HKCU "${UNINSTKEY}" "UninstallString" '"$INSTDIR\uninstall.exe"'
  WriteRegStr HKCU "${UNINSTKEY}" "URLInfoAbout" "https://github.com/Ascandir/Ascandir---WoW-Forever---Xeneon-Edge-Addon"
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoModify" 1
  WriteRegDWORD HKCU "${UNINSTKEY}" "NoRepair" 1
  ${GetSize} "$INSTDIR" "/S=0K" $0 $1 $2
  WriteRegDWORD HKCU "${UNINSTKEY}" "EstimatedSize" $0
SectionEnd

Section "Ingame-Addon in WoW installieren" SecAddon
  ${If} $WowDir != ""
    SetOutPath "$WowDir\Interface\AddOns\Ascandir_XeneonEdge"
    File "${ROOT}\addon\Ascandir_XeneonEdge\*.*"
    ; Begleit-App den WoW-Ordner mitteilen
    WriteRegStr HKCU "Software\Ascandir\XeneonEdge" "WowPath" "$WowDir"
  ${EndIf}
SectionEnd

Section "Mit Windows starten" SecAutostart
  WriteRegStr HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}" '"$INSTDIR\${EXE}" --autostart'
SectionEnd

LangString DESC_App ${LANG_GERMAN} "Die kleine Begleit-App, die die Daten aus WoW an die Widgets gibt."
LangString DESC_Addon ${LANG_GERMAN} "Kopiert das Addon Ascandir_XeneonEdge in deinen WoW-Forever-Ordner."
LangString DESC_Auto ${LANG_GERMAN} "Startet die Begleit-App automatisch mit Windows (im Infobereich, ohne Fenster)."
!insertmacro MUI_FUNCTION_DESCRIPTION_BEGIN
  !insertmacro MUI_DESCRIPTION_TEXT ${SecApp} $(DESC_App)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAddon} $(DESC_Addon)
  !insertmacro MUI_DESCRIPTION_TEXT ${SecAutostart} $(DESC_Auto)
!insertmacro MUI_FUNCTION_DESCRIPTION_END


; ------------------------------------------------------------ WoW-Ordner vorschlagen
Function .onInit
  StrCpy $WowDir ""
  ReadRegStr $0 HKLM "SOFTWARE\WOW6432Node\Blizzard Entertainment\World of Warcraft" "InstallPath"
  ${If} $0 != ""
    ${GetParent} "$0" $1
    IfFileExists "$1\_forever_\*.*" 0 +2
      StrCpy $WowDir "$1\_forever_"
  ${EndIf}
  ${If} $WowDir == ""
    StrCpy $3 "D:\Battle.net\Games\World of Warcraft\_forever_"
    IfFileExists "$3\*.*" 0 +2
      StrCpy $WowDir $3
  ${EndIf}
  ${If} $WowDir == ""
    StrCpy $3 "C:\Program Files (x86)\World of Warcraft\_forever_"
    IfFileExists "$3\*.*" 0 +2
      StrCpy $WowDir $3
  ${EndIf}
  ${If} $WowDir == ""
    StrCpy $WowDir "C:\Program Files (x86)\World of Warcraft\_forever_"
  ${EndIf}
FunctionEnd

Function WowPagePre
  ${IfNot} ${SectionIsSelected} ${SecAddon}
    Abort
  ${EndIf}
FunctionEnd

Function ImportWidgets
  ; jede .icuewidget-Datei öffnen -> iCUE startet den Import-Assistenten
  FindFirst $0 $1 "$INSTDIR\icue\*.icuewidget"
  loop:
    StrCmp $1 "" done
    ExecShell "open" "$INSTDIR\icue\$1"
    Sleep 1500
    FindNext $0 $1
    Goto loop
  done:
  FindClose $0
FunctionEnd

!include "Sections.nsh"

; ------------------------------------------------------------ Deinstallation
Section "Uninstall"
  nsExec::Exec 'taskkill /IM ${EXE} /F'
  Sleep 300
  DeleteRegValue HKCU "Software\Microsoft\Windows\CurrentVersion\Run" "${APPNAME}"
  DeleteRegKey HKCU "${UNINSTKEY}"
  DeleteRegKey HKCU "Software\Ascandir\XeneonEdge"
  RMDir /r "$SMPROGRAMS\${APPNAME}"
  RMDir /r "$INSTDIR\widget"
  RMDir /r "$INSTDIR\icue"
  RMDir /r "$INSTDIR\addon"
  Delete "$INSTDIR\${EXE}"
  Delete "$INSTDIR\${EXE}.config"
  Delete "$INSTDIR\app.ico"
  Delete "$INSTDIR\uninstall.exe"
  RMDir "$INSTDIR"
  MessageBox MB_YESNO "Zwischengespeicherte Daten (Karten, Icons, Einstellungen) ebenfalls löschen?" IDNO +2
    RMDir /r "$LOCALAPPDATA\${APPNAME}"
SectionEnd
