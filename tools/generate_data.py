"""Generate web/game-data.json from Base Files/Data for the Baba Is You WASM port."""

import json
import os
import re
import struct
import zlib

REPO_ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), '..'))
DATA_DIR = os.path.join(REPO_ROOT, 'Base Files', 'Data')
OUT_DIR = os.path.join(REPO_ROOT, 'web')


def parse_tiles(values_lua_path):
    with open(values_lua_path, encoding='utf-8', errors='replace') as fh:
        source = fh.read()

    tiles = {}
    name_to_class = {}

    for match in re.finditer(r'\t(object\d+) =\s*\{(.*?)\n\t\}', source, re.S):
        obj_id, body = match.groups()

        def read_str(key):
            m = re.search(r'\b' + key + r' = "([^"]*)"', body)
            return m.group(1) if m else None

        def read_int(key):
            m = re.search(r'\b' + key + r' = (-?\d+)', body)
            return int(m.group(1)) if m else None

        def read_pair(key):
            m = re.search(r'\b' + key + r' = \{\s*(-?\d+),\s*(-?\d+)\s*\}', body)
            return [int(m.group(1)), int(m.group(2))] if m else None

        tile = read_pair('tile')
        if not tile:
            continue

        name = read_str('name') or obj_id
        tiling = read_int('tiling')
        tiles[obj_id] = {
            'name': name,
            'sprite': read_str('sprite') or name,
            'root': bool(re.search(r'\bsprite_in_root = true', body)),
            'unittype': read_str('unittype') or 'object',
            'type': read_int('type') or 0,
            'tiling': tiling if tiling is not None else -1,
            'layer': read_int('layer') or 10,
            'colour': read_pair('colour') or [0, 3],
            'active': read_pair('active'),
            'tile': tile,
        }
        name_to_class[name] = obj_id

    tiles['edge'] = {
        'name': 'edge',
        'sprite': 'edge',
        'root': True,
        'unittype': 'object',
        'type': 0,
        'tiling': 1,
        'layer': 1,
        'colour': [0, 2],
        'active': None,
        'tile': [0, 0],
    }
    name_to_class['edge'] = 'edge'
    return tiles, name_to_class


def extract_zlib_chunks(raw, marker):
    chunks = []
    pos = 0
    while True:
        idx = raw.find(marker, pos)
        if idx < 0:
            break
        zpos = raw.find(b'\x78\x01', idx)
        if zpos < 0:
            raise ValueError(f'missing zlib stream after {marker!r} at {idx}')
        decomp = zlib.decompressobj()
        data = decomp.decompress(raw[zpos:]) + decomp.flush()
        chunks.append(data)
        consumed = len(raw[zpos:]) - len(decomp.unused_data)
        pos = zpos + max(consumed, 1)
    return chunks


def parse_level(path):
    with open(path, 'rb') as fh:
        raw = fh.read()
    if not raw.startswith(b'ACHTUNG!'):
        raise ValueError(f'bad level header in {path}')

    layr_idx = raw.index(b'LAYR')
    width = struct.unpack_from('<I', raw, layr_idx + 10)[0]
    height = struct.unpack_from('<I', raw, layr_idx + 14)[0]

    mains = extract_zlib_chunks(raw, b'MAIN')
    datas = extract_zlib_chunks(raw, b'DATA')

    layers = []
    expected_cells = width * height
    for idx, main_bytes in enumerate(mains):
        if len(main_bytes) != expected_cells * 2:
            raise ValueError(
                f'{path} layer {idx}: main len {len(main_bytes)} != {expected_cells * 2}'
            )
        dirs = (
            datas[idx]
            if idx < len(datas) and len(datas[idx]) == expected_cells
            else bytes([3]) * expected_cells
        )
        objs = []
        values = struct.unpack(f'<{expected_cells}H', main_bytes)
        for cell_idx, val in enumerate(values):
            if val == 0xFFFF:
                continue
            objs.append({
                'x': cell_idx % width,
                'y': cell_idx // width,
                'tx': val & 0xFF,
                'ty': val >> 8,
                'd': dirs[cell_idx],
            })
        layers.append(objs)
    return {'w': width, 'h': height, 'layers': layers}


def main():
    tiles, name_to_class = parse_tiles(os.path.join(DATA_DIR, 'values.lua'))

    levels = {}
    texts = {}
    worlds_root = os.path.join(DATA_DIR, 'Worlds')
    for world in sorted(os.listdir(worlds_root)):
        world_dir = os.path.join(worlds_root, world)
        if not os.path.isdir(world_dir):
            continue
        levels[world] = {}
        for filename in sorted(os.listdir(world_dir)):
            full_path = os.path.join(world_dir, filename)
            rel_path = f'Data/Worlds/{world}/{filename}'
            if filename.endswith('.l'):
                levels[world][filename[:-2]] = parse_level(full_path)
            elif filename.endswith('.ld') or filename == 'world_data.txt':
                with open(full_path, encoding='utf-8', errors='replace') as fh:
                    texts[rel_path] = fh.read()

    for rel in ('levels.m', 'map0.m', 'endingflowers.txt'):
        full_path = os.path.join(DATA_DIR, rel)
        if os.path.exists(full_path):
            with open(full_path, encoding='utf-8', errors='replace') as fh:
                texts['Data/' + rel] = fh.read()

    lang_dir = os.path.join(DATA_DIR, 'Languages')
    for filename in sorted(os.listdir(lang_dir)):
        if filename.endswith('.txt'):
            full_path = os.path.join(lang_dir, filename)
            with open(full_path, encoding='utf-8', errors='replace') as fh:
                texts['Data/Languages/' + filename] = fh.read()

    themes_dir = os.path.join(DATA_DIR, 'Themes')
    for filename in sorted(os.listdir(themes_dir)):
        full_path = os.path.join(themes_dir, filename)
        if os.path.isfile(full_path):
            with open(full_path, encoding='utf-8', errors='replace') as fh:
                texts['Data/Themes/' + filename] = fh.read()

    sprite_files = {
        'root': sorted(
            fn for fn in os.listdir(os.path.join(DATA_DIR, 'Sprites'))
            if fn.endswith('.png')
        )
    }
    for world in sorted(os.listdir(worlds_root)):
        sprites_dir = os.path.join(worlds_root, world, 'Sprites')
        if os.path.isdir(sprites_dir):
            sprite_files[world] = sorted(
                fn for fn in os.listdir(sprites_dir) if fn.endswith('.png')
            )

    music_dir = os.path.join(DATA_DIR, 'Music')
    music_files = {
        'root': sorted(
            fn[:-4] for fn in os.listdir(music_dir) if fn.endswith('.ogg')
        ) if os.path.isdir(music_dir) else []
    }
    for world in sorted(os.listdir(worlds_root)):
        wmusic_dir = os.path.join(worlds_root, world, 'Music')
        if os.path.isdir(wmusic_dir):
            music_files[world] = sorted(
                fn[:-4] for fn in os.listdir(wmusic_dir) if fn.endswith('.ogg')
            )

    bundle = {
        'tiles': tiles,
        'nameToClass': name_to_class,
        'levels': levels,
        'texts': texts,
        'spriteFiles': sprite_files,
        'musicFiles': music_files,
    }
    os.makedirs(OUT_DIR, exist_ok=True)
    out_path = os.path.join(OUT_DIR, 'game-data.json')
    with open(out_path, 'w', encoding='utf-8') as fh:
        json.dump(bundle, fh, separators=(',', ':'))

    print(
        f'Generated {out_path}: {len(tiles)} tiles, '
        f'{sum(len(v) for v in levels.values())} levels across {len(levels)} worlds, '
        f'{len(texts)} text files ({os.path.getsize(out_path):,} bytes)'
    )


if __name__ == '__main__':
    main()
