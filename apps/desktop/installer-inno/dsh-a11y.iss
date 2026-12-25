#define MyAppName "DSH A11y"
#ifndef MyAppVersion
  #error MyAppVersion must be supplied by build.ps1
#endif
#define MyAppPublisher "DSH A11y contributors"
#define MyAppURL "https://github.com/chojiro/deepseek-harness"
#define MyAppExeName "DSH A11y.exe"
#ifndef PayloadDir
  #define PayloadDir "..\.desktop-build\targets\win-x64\unsigned-artifacts\win-unpacked"
#endif

[Setup]
AppId={{E9D508BC-6F8F-4D4C-AB91-34B2192C35F7}
AppName={#MyAppName}
AppVersion={#MyAppVersion}
AppVerName={#MyAppName} {#MyAppVersion}
AppPublisher={#MyAppPublisher}
AppPublisherURL={#MyAppURL}
AppSupportURL={#MyAppURL}
SetupIconFile=assets\setup.ico
WizardImageFile=assets\wizard-sidebar.png
WizardSmallImageFile=assets\wizard-small.png
DefaultDirName={localappdata}\Programs\DSH A11y
DefaultGroupName={#MyAppName}
DisableProgramGroupPage=yes
DisableWelcomePage=no
OutputDir=..\.desktop-build\targets\win-x64\inno-artifacts
OutputBaseFilename=dsh-a11y-{#MyAppVersion}-win-x64-unsigned
Compression=lzma2/fast
SolidCompression=yes
WizardStyle=modern dynamic
PrivilegesRequired=lowest
ArchitecturesAllowed=x64compatible
ArchitecturesInstallIn64BitMode=x64compatible
UninstallDisplayIcon={app}\{#MyAppExeName}
UninstallDisplayName={#MyAppName}
CloseApplications=yes
RestartApplications=no

[Languages]
Name: "english"; MessagesFile: "compiler:Default.isl"
Name: "german"; MessagesFile: "compiler:Languages\German.isl"
Name: "spanish"; MessagesFile: "compiler:Languages\Spanish.isl"
Name: "french"; MessagesFile: "compiler:Languages\French.isl"
Name: "japanese"; MessagesFile: "compiler:Languages\Japanese.isl"
Name: "brazilianportuguese"; MessagesFile: "compiler:Languages\BrazilianPortuguese.isl"
Name: "russian"; MessagesFile: "compiler:Languages\Russian.isl"
Name: "chinesesimplified"; MessagesFile: "languages\ChineseSimplified.isl"

[Tasks]
Name: "desktopicon"; Description: "{cm:CreateDesktopIcon}"; GroupDescription: "{cm:AdditionalIcons}"; Flags: unchecked

[Files]
Source: "{#PayloadDir}\*"; DestDir: "{app}"; Flags: ignoreversion recursesubdirs createallsubdirs
Source: "..\scripts\uninstall-registration.ps1"; DestDir: "{app}\uninstall"; Flags: ignoreversion
Source: "..\scripts\command-path.ps1"; DestDir: "{app}\uninstall"; Flags: ignoreversion

[Icons]
Name: "{userprograms}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"
Name: "{userdesktop}\{#MyAppName}"; Filename: "{app}\{#MyAppExeName}"; Tasks: desktopicon

[Run]
Filename: "{app}\{#MyAppExeName}"; Description: "{cm:LaunchProgram,{#StringChange(MyAppName, '&', '&&')}}"; Flags: nowait postinstall skipifsilent unchecked
Filename: "{app}\{#MyAppExeName}"; Parameters: "--updated"; Flags: nowait; Check: IsUpdateSetup

[UninstallRun]
Filename: "{sys}\WindowsPowerShell\v1.0\powershell.exe"; Parameters: "-NoProfile -NonInteractive -ExecutionPolicy Bypass -File ""{app}\uninstall\uninstall-registration.ps1"" -Directory ""{app}"" -ExecutableName ""{#MyAppExeName}"" -EnvironmentKey ""Environment"" -OwnerKey ""Software\DeepSeekHarness\Command"" -ProtocolKey ""Software\Classes\dsh"" -ReportPath ""{tmp}\dsha11y-uninstall-registration.txt"""; Flags: runhidden waituntilterminated; RunOnceId: "DshRemoveOwnedRegistrations"

[UninstallDelete]
Type: filesandordirs; Name: "{userappdata}\@deepseek-ai\dsh-desktop"
Type: filesandordirs; Name: "{userappdata}\{#MyAppName}"

[Code]
var
  UpdateMode: Boolean;
  UpdatePid: DWORD;

function OpenProcess(DesiredAccess: DWORD; InheritHandle: BOOL; ProcessId: DWORD): THANDLE;
  external 'OpenProcess@kernel32.dll stdcall';
function WaitForSingleObject(Handle: THANDLE; Milliseconds: DWORD): DWORD;
  external 'WaitForSingleObject@kernel32.dll stdcall';
function CloseHandle(Handle: THANDLE): BOOL;
  external 'CloseHandle@kernel32.dll stdcall';

function IsUpdateSetup: Boolean;
begin
  Result := UpdateMode;
end;

procedure ReadUpdateArguments;
var
  Index: Integer;
  Argument: string;
  Value: string;
  Prefix: string;
begin
  UpdateMode := False;
  UpdatePid := 0;
  Prefix := '/DSHA11YUPDATE=';
  for Index := 1 to ParamCount do
  begin
    Argument := ParamStr(Index);
    if CompareText(Copy(Argument, 1, Length(Prefix)), Prefix) = 0 then
    begin
      Value := Copy(Argument, Length(Prefix) + 1, Length(Argument));
      if (Value <> '') and (StrToIntDef(Value, 0) > 0) then
      begin
        UpdateMode := True;
        UpdatePid := StrToInt(Value);
      end;
    end;
  end;
end;

function WaitForPreviousApplication: Boolean;
var
  Handle: THANDLE;
  WaitResult: DWORD;
begin
  if UpdatePid = 0 then
  begin
    Result := True;
    Exit;
  end;
  Handle := OpenProcess($00100000, False, UpdatePid);
  if Handle = 0 then
  begin
    Result := True;
    Exit;
  end;
  WaitResult := WaitForSingleObject(Handle, 10000);
  CloseHandle(Handle);
  Result := WaitResult = 0;
end;

function InitializeSetup: Boolean;
begin
  ReadUpdateArguments;
  Result := True;
end;

function PrepareToInstall(var NeedsRestart: Boolean): String;
begin
  Result := '';
  if UpdateMode and not WaitForPreviousApplication then
    Result := 'DSH A11y did not exit within ten seconds. Quit it from the system tray, then run the installer again.';
end;

function NormalizePath(const Path: string): string;
begin
  Result := Lowercase(Path);
  while (Length(Result) > 3) and (Result[Length(Result)] = '\') do
    Delete(Result, Length(Result), 1);
end;

function ValidInstallPath(const Path: string): Boolean;
var
  Index: Integer;
  Normalized: string;
begin
  Result := False;
  if (Length(Path) < 4) or (Length(Path) > 180) then Exit;
  if Copy(Path, 2, 2) <> ':\' then Exit;
  for Index := 3 to Length(Path) do
  begin
    if (Path[Index] < ' ') or (Pos(Path[Index], ':*?"<>|') > 0) then Exit;
  end;
  Normalized := NormalizePath(Path);
  if (Normalized = NormalizePath(ExpandConstant('{win}'))) or
     (Normalized = NormalizePath(ExpandConstant('{sys}'))) or
     (Normalized = NormalizePath(ExpandConstant('{commonpf}'))) or
     (Normalized = NormalizePath(ExpandConstant('{commonpf32}'))) or
     (Normalized = NormalizePath(ExpandConstant('{userpf}'))) or
     (Normalized = NormalizePath(GetEnv('USERPROFILE'))) or
     (Normalized = NormalizePath(ExpandConstant('{localappdata}'))) then Exit;
  Result := True;
end;

function NextButtonClick(CurPageID: Integer): Boolean;
begin
  Result := True;
  if CurPageID = wpSelectDir then
  begin
    if not ValidInstallPath(WizardDirValue) then
    begin
      MsgBox('Choose a full local folder path. Drive roots and system folders are not supported.', mbError, MB_OK);
      Result := False;
    end;
  end;
end;
