; Página del instalador de Alex: dónde guardar los datos.
; electron-builder incluye este fichero automáticamente (build/installer.nsh).
; La elección se guarda en $INSTDIR\alex-install.json y la app la lee solo en el primer arranque.
; Instalación silenciosa: Alex-Setup.exe /S /DATAMODE=sync /AI=1 /VOICE=1  (por defecto: local, sin IA ni voz)
; La IA y la voz no se descargan aquí: Alex las descarga en su primer arranque (con progreso en Ajustes).

!include nsDialogs.nsh
!include FileFunc.nsh

!macro customPageAfterChangeDir
  Var AlexDataMode
  Var AlexRadioLocal
  Var AlexRadioSync
  Var AlexAi
  Var AlexVoice
  Var AlexCheckAi
  Var AlexCheckVoice

  Page custom AlexDataPageCreate AlexDataPageLeave
  Page custom AlexAiPageCreate AlexAiPageLeave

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

  Function AlexAiPageCreate
    ${if} ${isUpdated}
      Abort
    ${endif}
    !insertmacro MUI_HEADER_TEXT "Inteligencia local (opcional)" "Todo funciona en tu PC: nada sale de tu ordenador."
    nsDialogs::Create 1018
    Pop $0
    ${if} $0 == error
      Abort
    ${endif}

    ${NSD_CreateLabel} 0 0 100% 20u "Alex entiende órdenes sencillas sin instalar nada. Si quieres, puede descargar también:"
    Pop $0

    ${NSD_CreateCheckbox} 0 24u 100% 12u "IA para entender órdenes complejas (llama.cpp + Qwen, unos 1 GB)"
    Pop $AlexCheckAi
    ${NSD_CreateCheckbox} 0 44u 100% 12u "Hablar con Alex: voz en español con Whisper (unos 500 MB)"
    Pop $AlexCheckVoice

    ${NSD_CreateLabel} 0 70u 100% 40u "Se descargan la primera vez que abras Alex y verás el progreso en Ajustes › Inteligencia local. También puedes instalarlas, cambiarlas o quitarlas más adelante desde ahí."
    Pop $0

    ${if} $AlexAi == "true"
      ${NSD_Check} $AlexCheckAi
    ${endif}
    ${if} $AlexVoice == "true"
      ${NSD_Check} $AlexCheckVoice
    ${endif}
    nsDialogs::Show
  FunctionEnd

  Function AlexAiPageLeave
    ${NSD_GetState} $AlexCheckAi $0
    ${if} $0 == ${BST_CHECKED}
      StrCpy $AlexAi "true"
    ${else}
      StrCpy $AlexAi "false"
    ${endif}
    ${NSD_GetState} $AlexCheckVoice $0
    ${if} $0 == ${BST_CHECKED}
      StrCpy $AlexVoice "true"
    ${else}
      StrCpy $AlexVoice "false"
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

  ; en el asistente, IA y voz vienen marcadas; en silencio, solo si se piden con /AI=1 /VOICE=1
  ${if} ${Silent}
    StrCpy $AlexAi "false"
    StrCpy $AlexVoice "false"
  ${else}
    StrCpy $AlexAi "true"
    StrCpy $AlexVoice "true"
  ${endif}
  ClearErrors
  ${GetOptions} $R0 "/AI=" $R1
  ${ifNot} ${Errors}
    ${if} $R1 == "1"
      StrCpy $AlexAi "true"
    ${else}
      StrCpy $AlexAi "false"
    ${endif}
  ${endif}
  ClearErrors
  ${GetOptions} $R0 "/VOICE=" $R1
  ${ifNot} ${Errors}
    ${if} $R1 == "1"
      StrCpy $AlexVoice "true"
    ${else}
      StrCpy $AlexVoice "false"
    ${endif}
  ${endif}
!macroend

!macro customInstall
  ${ifNot} ${isUpdated}
    FileOpen $0 "$INSTDIR\alex-install.json" w
    FileWrite $0 '{"dataMode":"$AlexDataMode","ai":$AlexAi,"voice":$AlexVoice}'
    FileClose $0
  ${endif}
!macroend
