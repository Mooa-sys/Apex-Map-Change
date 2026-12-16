const { readFile, writeFile } = require('node:fs/promises');

// electron-builder's one-click template targets Program Files even with perMachine=false.
module.exports = async function msiProjectCreated(projectFile) {
  let xml = await readFile(projectFile, 'utf8');
  function replace(pattern, replacement) {
    if (!pattern.test(xml)) throw new Error(`Unexpected electron-builder MSI template: ${pattern}`);
    xml = xml.replace(pattern, replacement);
  }

  replace(/<Package Compressed="yes" InstallerVersion="500"\/>/,
    '<Package Compressed="yes" InstallerVersion="500" InstallScope="perUser"/>');
  // MSZIP avoids the high-compression LZX pass over the Electron runtime.
  xml = xml.replace('<MediaTemplate CompressionLevel="high"', '<MediaTemplate CompressionLevel="mszip"');
  // The bootstrapper may choose any writable folder. Give files stable component IDs
  // independent of that path, without claiming ownership of the parent Programs folder.
  replace(/<Directory Id="ProgramFiles64Folder">\s*<Directory Id="APPLICATIONFOLDER"[^>]*\/>\s*<\/Directory>/,
    `<Directory Id="APPLICATIONFOLDER" Name="Apex Map Change"
                 ComponentGuidGenerationSeed="1EE25ACD-20DD-4575-949F-B9CFB687DBF1"/>`);

  const key = 'Software\\Apex Map Change';
  replace(/<Property Id="ALLUSERS"[^>]*\/>\s*<Property Id="MSIINSTALLPERUSER"[^>]*\/>/,
    `<Property Id="MSIRESTARTMANAGERCONTROL" Value="DisableShutdown"/>
    <Property Id="REBOOT" Value="ReallySuppress"/>
    <Property Id="ARPNOMODIFY" Value="1"/>
    <Property Id="DESKTOPSHORTCUT" Value="1" Secure="yes"/>
    <Property Id="APPLICATIONFOLDER" Secure="yes"/>
    <Property Id="PREVIOUSFOLDER" Secure="yes">
      <RegistrySearch Id="FindPreviousFolder" Root="HKCU" Key="${key}" Name="InstallLocation" Type="raw"/>
    </Property>
    <SetProperty Id="APPLICATIONFOLDER" Value="[LocalAppDataFolder]Programs\\Apex Map Change" Before="CostInitialize" Sequence="execute">
      NOT APPLICATIONFOLDER AND NOT PREVIOUSFOLDER
    </SetProperty>
    <SetProperty Action="RestorePreviousFolder" Id="APPLICATIONFOLDER" Value="[PREVIOUSFOLDER]" Before="CostInitialize" Sequence="execute">
      NOT APPLICATIONFOLDER AND PREVIOUSFOLDER
    </SetProperty>
    <SetProperty Id="ARPINSTALLLOCATION" Value="[APPLICATIONFOLDER]" After="CostFinalize" Sequence="execute"/>
    <SetProperty Id="REINSTALL" Value="ALL" Before="CostInitialize" Sequence="execute">
      Installed AND NOT (REMOVE OR REINSTALL OR UPGRADINGPRODUCTCODE)
    </SetProperty>`);

  // Only the separate, transitive component follows the desktop choice on install/repair.
  // Leave the Start menu shortcut, upgrade identity and standard uninstall actions intact.
  const desktop = /<Shortcut Id="desktopShortcut"[^>]*\/>/;
  const shortcut = xml.match(desktop)?.[0];
  replace(desktop, '');
  replace(/<\/ComponentGroup>/, `
      <Component Id="InstallLocation" Guid="*">
        <RegistryValue Root="HKCU" Key="${key}" Name="InstallLocation" Type="string" Value="[APPLICATIONFOLDER]" KeyPath="yes"/>
      </Component>
      <Component Id="DesktopLink" Guid="*" Transitive="yes">
        <Condition>DESKTOPSHORTCUT = "1"</Condition>
        ${shortcut.replace('Advertise="yes"', 'Target="[#mainExecutable]"')}
        <RegistryValue Root="HKCU" Key="${key}" Name="DesktopShortcut" Type="string" Value="1" KeyPath="yes"/>
      </Component>
    </ComponentGroup>`);

  await writeFile(projectFile, xml);
};
