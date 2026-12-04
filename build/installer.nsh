; Página del instalador de Alex: dónde guardar los datos.
; electron-builder incluye este fichero automáticamente (build/installer.nsh).
; La elección se guarda en $INSTDIR\alex-install.json y la app la lee solo en el primer arranque.
; Instalación silenciosa: Alex-Setup.exe /S /DATAMODE=sync  (por defecto, local)

!include nsDialogs.nsh
!include FileFunc.nsh

!macro customPageAfterChangeDir
  Var AlexDataMode
  Var AlexRadioLocal
  Var AlexRadioSync

  Page custom AlexDataPageCreate AlexDataPageLeave

  Function AlexDataPageCreate
    ; en una actualización se respeta lo que ya hubiera
    ${if} ${isUpdated}
      Abort
    ${endif}
    !insertmacro MUI_HEADER_TEXT "¿Dónde guardamos tus datos?" "Podrás cambiarlo cuando quieras en Ajustes › Tus datos."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endif}

    ${NSD_CreateRadioButton} 0 0 100% 12u "Solo en este dispositivo"
    Pop $AlexRadioLocal
    ${NSD_CreateLabel} 14u 13u -14u 20u "Tus tareas y citas se guardan solo en este PC y Alex no se conecta a ningún servidor. Lo más privado."
    Pop $0

    ${NSD_CreateRadioButton} 0 40u 100% 12u "Sincronizar con mi servidor (HomeLab)"
    Pop $AlexRadioSync
    ${NSD_CreateLabel} 14u 53u -14u 20u "Para usar tus datos también en el móvil y en otros equipos. Al abrir Alex te pedirá la dirección del servidor."
    Pop $0

    ${NSD_CreateLabel} 0 88u 100% 30u "Si eliges solo este dispositivo y más adelante montas el servidor, podrás pasar a sincronizar sin perder nada: al conectar, Alex sube todos tus datos."
    Pop $0

    ${if} $AlexDataMode == "sync"
      ${NSD_Check} $AlexRadioSync
    ${else}
      ${NSD_Check} $AlexRadioLocal
    ${endif}
    nsDialogs::Show
  FunctionEnd

  Function AlexDataPageLeave
    ${NSD_GetState} $AlexRadioSync $0
    ${if} $0 == ${BST_CHECKED}
      StrCpy $AlexDataMode "sync"
    ${else}
      StrCpy $AlexDataMode "local"
    ${endif}
  FunctionEnd
!macroend

!macro customInit
  StrCpy $AlexDataMode "local"
  ${GetParameters} $R0
  ClearErrors
  ${GetOptions} $R0 "/DATAMODE=" $R1
  ${ifNot} ${Errors}
    ${if} $R1 == "sync"
      StrCpy $AlexDataMode "sync"
    ${endif}
  ${endif}
!macroend

!macro customInstall
  ${ifNot} ${isUpdated}
    FileOpen $0 "$INSTDIR\alex-install.json" w
    FileWrite $0 '{"dataMode":"$AlexDataMode"}'
    FileClose $0
  ${endif}
!macroend
