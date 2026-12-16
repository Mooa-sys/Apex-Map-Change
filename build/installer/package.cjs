const { execFileSync } = require('node:child_process');
const { readdirSync, statSync, writeFileSync } = require('node:fs');
const { join, resolve } = require('node:path');
const { version } = require('../../package.json');

function directorySize(folder) {
  return readdirSync(folder, { withFileTypes: true }).reduce((sum, item) => {
    const path = join(folder, item.name);
    return sum + (item.isDirectory() ? directorySize(path) : statSync(path).size);
  }, 0);
}

function compile(setupDir, output) {
  const tools = join(process.env.WINDIR, 'Microsoft.NET', 'Framework64', 'v4.0.30319');
  const info = join(setupDir, 'BuildInfo.cs');
  const size = Math.ceil(directorySize(join(setupDir, 'win-unpacked')) / 1048576);
  writeFileSync(info, [
    'using System.Reflection;',
    '[assembly: AssemblyTitle("Apex Map Change Setup")]',
    '[assembly: AssemblyProduct("Apex Map Change")]',
    '[assembly: AssemblyVersion("' + version + '.0")]',
    'internal static class BuildInfo { public const int Megabytes = ' + size + '; }'
  ].join('\n'));
  execFileSync(join(tools, 'csc.exe'), [
    '/nologo', '/target:winexe', '/optimize+', '/platform:x64', '/codepage:65001',
    '/lib:' + join(tools, 'WPF'),
    '/reference:PresentationFramework.dll,PresentationCore.dll,WindowsBase.dll,System.Xaml.dll,System.Windows.Forms.dll',
    '/win32icon:' + join(setupDir, '.icon-ico', 'icon.ico'),
    '/resource:' + join(__dirname, 'Setup.xaml') + ',Setup.xaml',
    '/resource:' + resolve('src/renderer/public/map-backgrounds/storm-point.jpg') + ',map.jpg',
    '/resource:' + join(setupDir, 'payload.msi') + ',payload.msi',
    '/out:' + output, info, join(__dirname, 'Install.cs'), join(__dirname, 'Setup.cs')
  ], { stdio: 'inherit', windowsHide: true });
}

async function main() {
  if (process.platform !== 'win32') throw new Error('Build the Windows wizard on Windows x64.');
  const setupDir = resolve('release/setup');
  process.env.ELECTRON_BUILDER_CACHE ||= resolve('.vite/package-cache');
  const { build, Platform, Arch } = require('electron-builder');
  await build({
    targets: Platform.WINDOWS.createTarget('msi', Arch.x64),
    config: { directories: { output: setupDir } }
  });
  const output = resolve('release', 'Apex-Map-Change-Setup-' + version + '-x64.exe');
  compile(setupDir, output);
  console.log('Setup ready', output);
}

if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
module.exports = { compile };
