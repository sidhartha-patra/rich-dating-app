import argparse
import struct
import zipfile
from pathlib import Path


def alignment(data):
    if data[:6] != b"\x7fELF\x02\x01":
        raise ValueError("not a little-endian ELF64 file")
    offset = struct.unpack_from("<Q", data, 32)[0]
    size, count = struct.unpack_from("<HH", data, 54)
    values = []
    for i in range(count):
        header = offset + i * size
        kind = struct.unpack_from("<I", data, header)[0]
        if kind == 1:
            values.append(struct.unpack_from("<Q", data, header + 48)[0])
    return values


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("apk", type=Path)
    args = parser.parse_args()
    failures = []
    checked = 0
    with zipfile.ZipFile(args.apk) as apk:
        for name in apk.namelist():
            if not name.startswith(("lib/arm64-v8a/", "lib/x86_64/")) or not name.endswith(".so"):
                continue
            checked += 1
            values = alignment(apk.read(name))
            if not values or any(value < 0x4000 for value in values):
                failures.append(f"{name}: {values}")
    if failures:
        raise SystemExit("16 KB alignment failed: " + ", ".join(failures))
    print(f"16 KB alignment passed: {checked} native libraries inspected")


if __name__ == "__main__":
    main()
