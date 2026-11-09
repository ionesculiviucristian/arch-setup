#!/bin/bash
set -eu

package_dir="$(dirname "$(realpath "${BASH_SOURCE[0]}")")"
root_dir="${package_dir%/profiles/*}"

# shellcheck source=SCRIPTDIR/../../../../../lib/index.sh
source "${root_dir}/lib/index.sh"

grub::add_parameters "amdgpu.runpm=0"

exit 0
