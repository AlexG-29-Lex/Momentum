; electron-builder garde une copie de l'installateur dans ce dossier et l'y laisse à la désinstallation.
; Rien n'est effacé quand on installe une version par-dessus une autre.
!macro customUnInstall
  ${ifNot} ${isUpdated}
    RMDir /r "$LOCALAPPDATA\momentum-updater"
  ${endIf}
!macroend
