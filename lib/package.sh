# shellcheck shell=bash

# @description Print a definition's repository: core, extra, multilib, aur
# or external.
# @arg $1 string Path to the definition .yml
# @exitcode 1 Unknown repository.url
package::repository_type() {
  local usage="Usage: package::repository_type <definition yml>"
  local yml=${1:-}

  if [ -z "${yml}" ]; then
    log::error "${usage}"
    return 2
  fi

  local url
  url=$(yq -r '.repository.url // ""' "${yml}")

  case "${url}" in
  "") echo "external" ;;
  https://aur.archlinux.org/packages/*) echo "aur" ;;
  https://archlinux.org/packages/*)
    url=${url#https://archlinux.org/packages/}
    echo "${url%%/*}"
    ;;
  *)
    log::error "Unknown repository.url ${url} in ${yml}"
    return 1
    ;;
  esac
}

# @description Print a definition's package name.
# @arg $1 string Path to the definition .yml
package::name() {
  local usage="Usage: package::name <definition yml>"
  local yml=${1:-}

  if [ -z "${yml}" ]; then
    log::error "${usage}"
    return 2
  fi

  local url
  url=$(yq -r '.repository.url // ""' "${yml}")

  if [ -n "${url}" ]; then
    url=${url%/}
    echo "${url##*/}"
  elif [ "$(basename "${yml}")" = "package.yml" ]; then
    basename "$(dirname "${yml}")"
  else
    basename "${yml}" .yml
  fi
}

# @description Tell whether a definition is installed; an external package
# counts as installed, since pacman does not know it.
# @arg $1 string Path to the definition .yml
# @exitcode 1 The package is not installed
package::installed() {
  local usage="Usage: package::installed <definition yml>"
  local yml=${1:-}

  if [ -z "${yml}" ]; then
    log::error "${usage}"
    return 2
  fi

  [ "$(package::repository_type "${yml}")" = "external" ] ||
    pacman -Q "$(package::name "${yml}")" &>/dev/null
}

# @description Print the folder of a package or driver definition, from the
# first repository that has it.
# @arg $1 string Package or driver folder name
# @internal
package::_dir() {
  local yml
  yml=$(file::find \
    "repositories/packages/$1/package.yml" \
    "repositories/drivers/$1/package.yml")

  if [ -n "${yml}" ]; then
    dirname "${yml}"
  fi
}
