"""Validate generated web/game-data.json against Base Files/Data."""

import json
import os
import sys

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
BUNDLE_PATH = os.path.join(REPO_ROOT, 'web', 'game-data.json')


def main():
    with open(BUNDLE_PATH, encoding='utf-8') as fh:
        bundle = json.load(fh)

    errors = []
    if len(bundle.get('tiles', {})) < 150:
        errors.append('tile metadata is incomplete')
    if len(bundle.get('texts', {})) < 600:
        errors.append('level metadata text bundle is incomplete')

    levels = bundle.get('levels', {})
    if len(levels.get('baba', {})) < 280:
        errors.append('baba campaign levels are incomplete')

    first = levels.get('baba', {}).get('0level')
    if not first:
        errors.append('0level is missing')
    else:
        if (first.get('w'), first.get('h')) != (35, 20):
            errors.append(f"0level dimensions are wrong: {first.get('w')}x{first.get('h')}")
        placements = sum(len(layer) for layer in first.get('layers', []))
        if placements < 50:
            errors.append(f'0level has too few object placements: {placements}')

    for world, world_levels in levels.items():
        for name, level in world_levels.items():
            if not level.get('layers'):
                errors.append(f'{world}/{name} has no layers')
            elif level['w'] <= 2 or level['h'] <= 2:
                errors.append(f'{world}/{name} has invalid dimensions')

    for asset in (
        'web/vendor/glue.wasm',
        'web/vendor/wasmoon.js',
        'web/assets/title.png',
        'web/assets/press_any_key.png',
        'web/assets/transition_blob.png',
    ):
        if not os.path.isfile(os.path.join(REPO_ROOT, asset)):
            errors.append(f'required runtime asset missing: {asset}')

    if errors:
        for error in errors[:50]:
            print(error, file=sys.stderr)
        sys.exit(1)

    print(
        f"Validated {sum(len(v) for v in levels.values())} levels, "
        f"{len(bundle['tiles'])} tiles, and {len(bundle['texts'])} metadata files"
    )


if __name__ == '__main__':
    main()
