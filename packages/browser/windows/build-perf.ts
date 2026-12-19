/** Build the Windows x64 app from a pinned WinPerf engine, with no checkout needed at runtime. */
import { $ } from "bun";
import { copyFileSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, renameSync, rmSync } from "node:fs";
import { join, resolve } from "node:path";
import { chromiumVersion } from "../src/chromium-version.ts";

const browser = resolve(import.meta.dir, "..");
const mirin = resolve(browser, "../../../mirin-browser/crates/mirin-metal");
const chromium = resolve(browser, "../../chromium");
const engine = resolve(process.env.CHROMIUM_OUT ?? join(chromium, "src/out/WinPerf"));
const output = join(import.meta.dir, "out/Perf");

// Fail before compiling or touching the installed app if given a developer engine.
export function checkWinPerf(gn: string, version: string, pinned: string): void {
  const flags = new Map<string, string>();
  for (const line of gn.split("\n")) {
    const match = /^\s*(\w+)\s*=\s*([^\s#]+)\s*(?:#.*)?$/.exec(line);
    if (match) flags.set(match[1]!, match[2]!);
  }
  for (const [key, value] of Object.entries({
    target_cpu: '"x64"', is_official_build: "true", is_debug: "false",
    is_component_build: "false", chrome_pgo_phase: "2", use_thin_lto: "true",
  })) {
    if (flags.get(key) !== value) throw new Error(`WinPerf requires ${key} = ${value} in args.gn`);
  }
  if (pinned === "unknown" || version !== pinned) throw new Error(`Expected Chromium ${pinned}, got ${version}`);
}

// An unmodified engine of the same version would otherwise install correctly
// but reject the first native stream. Scan incrementally even for a large DLL.
export async function checkNativeEngine(chunks: AsyncIterable<Uint8Array>): Promise<void> {
  const marker = Buffer.from("toasti-native-frames");
  let tail = Buffer.alloc(0);
  for await (const chunk of chunks) {
    const bytes = Buffer.from(chunk.buffer, chunk.byteOffset, chunk.byteLength);
    if (bytes.includes(marker)) return;
    const boundary = Buffer.concat([tail, bytes.subarray(0, marker.length - 1)]);
    if (boundary.includes(marker)) return;
    tail = Buffer.from((bytes.length >= marker.length ? bytes : boundary).subarray(1 - marker.length));
  }
  throw new Error("Missing native surfaces in chrome.dll. Run windows\\prepare-engine.cmd and rebuild WinPerf.");
}

function copyEngine(dest: string, version: string): void {
  // Runtime files from Chromium's chrome.release, in the flat build-tree layout.
  mkdirSync(join(dest, "locales"), { recursive: true });
  for (const name of [
    "chrome.exe", "chrome.dll", "chrome_elf.dll", "chrome_wer.dll", "eventlog_provider.dll",
    `${version}.manifest`, "icudtl.dat", "v8_context_snapshot.bin", "resources.pak",
    "chrome_100_percent.pak", "chrome_200_percent.pak", "d3dcompiler_47.dll", "dxcompiler.dll",
    "libEGL.dll", "libGLESv2.dll", "vk_swiftshader.dll", "vk_swiftshader_icd.json", "vulkan-1.dll",
  ]) copyFileSync(join(engine, name), join(dest, name));
  for (const name of readdirSync(join(engine, "locales"))) {
    if (name.endsWith(".pak")) copyFileSync(join(engine, "locales", name), join(dest, "locales", name));
  }
  if (!existsSync(join(dest, "locales/en-US.pak"))) throw new Error("WinPerf is missing its default locale");
  for (const name of ["resources", "MEIPreload", "IwaKeyDistribution", "hyphen-data"]) {
    cpSync(join(engine, name), join(dest, name), { recursive: true });
  }
  copyFileSync(join(chromium, "VERSION"), join(dest, "VERSION"));
  copyFileSync(join(chromium, "src/LICENSE"), join(dest, "LICENSE"));
}

function resourceCompiler(): string {
  const rc = Bun.which("rc.exe");
  if (rc) return rc;
  const sdk = join(process.env["ProgramFiles(x86)"]!, "Windows Kits/10/bin");
  const path = readdirSync(sdk).sort().reverse().map((v) => join(sdk, v, "x64/rc.exe")).find(existsSync);
  if (!path) throw new Error("Install the Windows SDK or put rc.exe on PATH");
  return path;
}

async function build(): Promise<void> {
  const gn = readFileSync(join(engine, "args.gn"), "utf8");
  const version = (await $`powershell.exe -NoProfile -NonInteractive -Command "(Get-Item chrome.exe).VersionInfo.ProductVersion"`
    .cwd(engine).text()).trim();
  checkWinPerf(gn, version, chromiumVersion());
  await checkNativeEngine(Bun.file(join(engine, "chrome.dll")).stream());
  console.log(`Building Toasti for Windows x64 with Chromium ${version}`);
  mkdirSync(join(import.meta.dir, "out"), { recursive: true });
  const resource = join(import.meta.dir, "out/toasti.res");
  await $`${resourceCompiler()} /nologo /fo ${resource} windows/toasti.rc`.cwd(browser);

  // Both helpers communicate over inherited pipes. Keep Rust's main entry
  // point, but don't allocate a Windows terminal when Toasti.exe starts them.
  const gui = ["-C", "link-arg=/SUBSYSTEM:WINDOWS", "-C", "link-arg=/ENTRY:mainCRTStartup"];
  const icon = "link-arg=" + resource;
  await $`cargo rustc --locked --release --bin mirin-metal-host -j 5 -- ${gui} -C ${icon}`.cwd(mirin).env({
    ...process.env, CARGO_PROFILE_RELEASE_LTO: "thin", CARGO_PROFILE_RELEASE_CODEGEN_UNITS: "8",
    CARGO_PROFILE_RELEASE_INCREMENTAL: "false", CARGO_TARGET_DIR: join(mirin, "target"),
  });

  // Keep the last working build until the whole new directory is ready.
  const stage = mkdtempSync(output + "-");
  try {
    await $`rustc --edition 2024 -O -C lto=thin -C link-arg=/DEBUG:NONE ${gui} windows/chrome-pipe.rs -o ${join(stage, "chrome-pipe.exe")}`.cwd(browser);
    const flags = [
      "--compile", "--production", "--format=esm", "--bytecode", "--define", "TOASTI_PACKAGED=true",
      "--no-compile-autoload-dotenv", "--no-compile-autoload-bunfig", "--windows-hide-console",
      "--windows-title=Toasti", "--windows-icon=assets/icon/toasti.ico", "--windows-description=Toasti Browser",
    ];
    await $`bun build src/main.tsx ${flags} --outfile ${join(stage, "Toasti.exe")}`.cwd(browser);
    copyFileSync(join(mirin, "target/release/mirin-metal-host.exe"), join(stage, "mirin-metal-host.exe"));
    for (const dir of ["fonts", "pages"]) {
      cpSync(join(browser, "assets", dir), join(stage, "assets", dir), { recursive: true });
    }
    copyFileSync(resolve(browser, "../../LICENSE"), join(stage, "LICENSE"));
    copyEngine(join(stage, "chromium"), version);
    const previous = stage + "-previous";
    if (existsSync(output)) renameSync(output, previous);
    try {
      renameSync(stage, output);
    } catch (error) {
      if (existsSync(previous)) renameSync(previous, output);
      throw error;
    }
    rmSync(previous, { force: true, recursive: true });
    console.log(`Ready: ${join(output, "Toasti.exe")}`);
  } finally {
    rmSync(stage, { force: true, recursive: true });
  }
}

if (import.meta.main) await build();
