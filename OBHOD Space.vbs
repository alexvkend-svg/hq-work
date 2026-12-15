Set shell = CreateObject("WScript.Shell")
Set fso = CreateObject("Scripting.FileSystemObject")
rootDir = fso.GetParentFolderName(WScript.ScriptFullName)
exePath = rootDir & "\frontend\release\win-unpacked\OBHOD Space.exe"

If fso.FileExists(exePath) Then
    shell.Run """" & exePath & """", 0, False
Else
    shell.CurrentDirectory = rootDir & "\frontend"
    shell.Run "cmd /c npm.cmd run dev", 0, False
End If
