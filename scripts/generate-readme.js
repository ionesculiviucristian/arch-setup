import fs from "fs";
import path from "path";
import ejs from "ejs";
import { load } from "js-yaml";

const readYaml = (filePath) => load(fs.readFileSync(filePath, "utf-8"));

const readDefinition = (filePath) => {
  const meta = readYaml(filePath);
  const url = meta.repository.url && new URL(meta.repository.url);
  const segments = url ? url.pathname.split("/").filter(Boolean) : [];
  const id =
    path.basename(filePath) === "package.yml"
      ? path.basename(path.dirname(filePath))
      : path.basename(filePath, ".yml");

  return {
    ...meta,
    name: segments.at(-1) ?? id,
    repositoryType: !url
      ? "external"
      : url.hostname === "aur.archlinux.org"
        ? "aur"
        : segments[1],
  };
};

// Profiles whose folder is gitignored stay out of the generated docs
const isPrivate = (name) => name.endsWith("-private");

const profileDirs = fs
  .readdirSync("./profiles", { withFileTypes: true })
  .filter((entry) => entry.isDirectory() && !isPrivate(entry.name))
  .map((entry) => path.join("./profiles", entry.name));

// A profile can own the definitions of its machine-specific packages
const repositoryBases = [
  ...profileDirs,
  ".",
].flatMap((root) =>
  ["repositories/packages", "repositories/drivers"]
    .map((base) => path.join(root, base))
    .filter((base) => fs.existsSync(base)),
);

// A profile folder that only adds scripts has no definition of its own
const resolvePackageDir = (name) => {
  for (const base of repositoryBases) {
    const dir = path.join(base, name);
    if (fs.existsSync(path.join(dir, "package.yml"))) return dir;
  }
  return null;
};

const resolvePkgMeta = (name) => {
  const pkgDir = resolvePackageDir(name);
  if (!pkgDir) throw new Error(`No package or driver definition for profile entry ${name}`);
  return { dir: pkgDir, meta: readDefinition(path.join(pkgDir, "package.yml")) };
};

const readDefinitions = (dir) =>
  fs
    .readdirSync(dir)
    .filter((f) => f.endsWith(".yml"))
    .map((f) => readDefinition(path.join(dir, f)));

const fonts = readDefinitions("./repositories/fonts");
const requirements = readDefinitions("./repositories/requirements");

const packageDefinitions = repositoryBases
  .flatMap((base) =>
    fs.readdirSync(base).map((dir) => path.join(base, dir, "package.yml"))
  )
  .filter((file) => fs.existsSync(file))
  .map(readDefinition);

// Group optional dependencies by the package that lists them
const optionalDependencies = {};

for (const meta of [...packageDefinitions, ...fonts, ...requirements]) {
  for (const { package: parent, reason } of meta.repository.optional_dependency_for || []) {
    optionalDependencies[parent] ??= [];
    optionalDependencies[parent].push({ ...meta, reason });
  }
}

// Load all profiles
// base, then the layers, then the profiles that include one
const profileRank = (name) => {
  if (name === "base") return 0;
  const includes = readYaml(`./profiles/${name}/profile.yml`).includes || [];
  return includes.some((include) => include !== "base") ? 2 : 1;
};

const profileNames = profileDirs
  .map((dir) => path.basename(dir))
  .sort((a, b) => profileRank(a) - profileRank(b) || a.localeCompare(b));

const profiles = profileNames.map((name) => {
  const profile = readYaml(`./profiles/${name}/profile.yml`);

  // Group packages by repository
  const byRepo = {};
  const plugins = [];

  for (const packageName of Object.keys(profile.packages || {})) {
    const { dir, meta } = resolvePkgMeta(packageName);
    const repo = meta.repositoryType;

    if (!byRepo[repo]) byRepo[repo] = [];
    byRepo[repo].push(meta);

    // Check for plugins.yml (browser plugins)
    const pluginsYml = path.join(dir, "plugins.yml");
    if (fs.existsSync(pluginsYml)) {
      plugins.push({ package: meta, ...readYaml(pluginsYml) });
    }
  }

  // Build groups: official (core+extra+multilib), external, aur
  const groups = [];
  const official = [
    ...(byRepo.core || []),
    ...(byRepo.extra || []),
    ...(byRepo.multilib || []),
  ];
  if (official.length > 0) {
    groups.push({ label: "Official Arch packages", packages: official });
  }
  if (byRepo.external) {
    groups.push({ label: "External packages", packages: byRepo.external });
  }
  if (byRepo.aur) {
    groups.push({ label: "AUR packages", packages: byRepo.aur });
  }

  // Drivers as a separate group
  const driverPkgs = Object.keys(profile.drivers || {})
    .map((driverName) => resolvePkgMeta(driverName).meta);

  if (driverPkgs.length > 0) {
    groups.push({ label: "Drivers", packages: driverPkgs });
  }

  if (name === "base") {
    groups.push({ label: "Fonts", packages: fonts });
    groups.push({ label: "Requirements", packages: requirements });
  }

  return {
    name,
    label: profile.name || name,
    includes: profile.includes || [],
    groups,
    plugins,
  };
});

const sortByLabel = (a, b) =>
  a.label.toLowerCase().localeCompare(b.label.toLowerCase());
const sortByName = (a, b) =>
  a.name.toLowerCase().localeCompare(b.name.toLowerCase());

const base = profiles.find((profile) => profile.name === "base");
const helpers = { optionalDependencies, sortByLabel, sortByName };

const render = async (template, data, output) => {
  const markdown = await ejs.renderFile(template, { ...helpers, ...data });

  fs.writeFileSync(output, markdown.replace(/\n{2,}$/, "\n"), "utf-8");
};

await render("./docs/readme/README.ejs", { base, profiles }, "README.md");

for (const profile of profiles) {
  await render("./docs/readme/PROFILE_README.ejs", { profile }, `./profiles/${profile.name}/README.md`);
}
