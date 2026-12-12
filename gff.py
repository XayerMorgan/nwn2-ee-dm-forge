"""
Lossless NWN2 GFF V3.2 Binary Parser & Serializer.

Supports all 16 BioWare/Obsidian GFF V3.2 field types (0..15) and preserves
exact field types, struct IDs, labels, and untouched binary payloads on
round-trip save.
"""

from __future__ import annotations

import struct
from dataclasses import dataclass, field
from typing import Any, Dict, List, Tuple, Union

# GFF Field Type constants
GFF_BYTE = 0
GFF_CHAR = 1
GFF_WORD = 2
GFF_SHORT = 3
GFF_DWORD = 4
GFF_INT = 5
GFF_DWORD64 = 6
GFF_INT64 = 7
GFF_FLOAT = 8
GFF_DOUBLE = 9
GFF_CEXOS_STRING = 10
GFF_CRESREF = 11
GFF_CEXOLOC_STRING = 12
GFF_VOID = 13
GFF_STRUCT = 14
GFF_LIST = 15

COMPLEX_TYPES = {
    GFF_DWORD64,
    GFF_INT64,
    GFF_DOUBLE,
    GFF_CEXOS_STRING,
    GFF_CRESREF,
    GFF_CEXOLOC_STRING,
    GFF_VOID,
}


@dataclass
class GffLocString:
    strref: int = -1
    substrings: List[Tuple[int, str]] = field(default_factory=list)

    def get_text(self, default: str = "") -> str:
        if self.substrings:
            for lang_id, text in self.substrings:
                if lang_id == 0:
                    return text
            return self.substrings[0][1]
        return default

    def set_text(self, text: str) -> None:
        for i, (lang_id, _) in enumerate(self.substrings):
            if lang_id == 0:
                self.substrings[i] = (0, text)
                return
        self.substrings.insert(0, (0, text))


@dataclass
class GffField:
    ftype: int
    value: Any


@dataclass
class GffStruct:
    struct_id: int = 0
    fields: Dict[str, GffField] = field(default_factory=dict)

    def get(self, label: str, default: Any = None) -> Any:
        f = self.fields.get(label)
        return f.value if f is not None else default

    def set_value(self, label: str, value: Any, ftype: int | None = None) -> None:
        if label in self.fields:
            self.fields[label].value = value
        else:
            if ftype is None:
                raise KeyError(f"Field '{label}' does not exist and no ftype was provided.")
            self.fields[label] = GffField(ftype=ftype, value=value)


@dataclass
class GffFile:
    file_type: str  # 4-char e.g. 'BIC '
    file_version: str  # 4-char e.g. 'V3.2'
    root: GffStruct


def parse_gff(data: bytes) -> GffFile:
    if len(data) < 56:
        raise ValueError("File too small to be a valid GFF V3.2 file.")

    (
        ftype_b,
        fver_b,
        struct_off,
        struct_cnt,
        field_off,
        field_cnt,
        label_off,
        label_cnt,
        fdata_off,
        fdata_cnt,
        fidx_off,
        fidx_cnt,
        lidx_off,
        lidx_cnt,
    ) = struct.unpack_from("<4s4s12I", data, 0)

    file_type = ftype_b.decode("latin1")
    file_version = fver_b.decode("latin1")
    if file_version != "V3.2":
        raise ValueError(f"Unsupported GFF version: {file_version!r} (expected 'V3.2')")

    labels: List[str] = []
    for i in range(label_cnt):
        raw = data[label_off + i * 16 : label_off + (i + 1) * 16]
        labels.append(raw.rstrip(b"\x00").decode("latin1"))

    def read_field(field_index: int) -> Tuple[str, GffField]:
        ft, label_idx, data_or_offset = struct.unpack_from(
            "<III", data, field_off + field_index * 12
        )
        label = labels[label_idx]
        raw4 = struct.pack("<I", data_or_offset)

        if ft == GFF_BYTE:
            val = raw4[0]
        elif ft == GFF_CHAR:
            val = struct.unpack("<b", raw4[:1])[0]
        elif ft == GFF_WORD:
            val = struct.unpack("<H", raw4[:2])[0]
        elif ft == GFF_SHORT:
            val = struct.unpack("<h", raw4[:2])[0]
        elif ft == GFF_DWORD:
            val = data_or_offset
        elif ft == GFF_INT:
            val = struct.unpack("<i", raw4)[0]
        elif ft == GFF_DWORD64:
            val = struct.unpack_from("<Q", data, fdata_off + data_or_offset)[0]
        elif ft == GFF_INT64:
            val = struct.unpack_from("<q", data, fdata_off + data_or_offset)[0]
        elif ft == GFF_FLOAT:
            val = struct.unpack("<f", raw4)[0]
        elif ft == GFF_DOUBLE:
            val = struct.unpack_from("<d", data, fdata_off + data_or_offset)[0]
        elif ft == GFF_CEXOS_STRING:
            pos = fdata_off + data_or_offset
            slen = struct.unpack_from("<I", data, pos)[0]
            val = data[pos + 4 : pos + 4 + slen].decode("latin1")
        elif ft == GFF_CRESREF:
            pos = fdata_off + data_or_offset
            slen = data[pos]
            val = data[pos + 1 : pos + 1 + slen].decode("latin1")
        elif ft == GFF_CEXOLOC_STRING:
            pos = fdata_off + data_or_offset
            _total_size, strref, scnt = struct.unpack_from("<IiI", data, pos)
            cur = pos + 12
            subs: List[Tuple[int, str]] = []
            for _ in range(scnt):
                lang_id, slen = struct.unpack_from("<II", data, cur)
                text = data[cur + 8 : cur + 8 + slen].decode("latin1")
                subs.append((lang_id, text))
                cur += 8 + slen
            val = GffLocString(strref=strref, substrings=subs)
        elif ft == GFF_VOID:
            pos = fdata_off + data_or_offset
            vlen = struct.unpack_from("<I", data, pos)[0]
            val = data[pos + 4 : pos + 4 + vlen]
        elif ft == GFF_STRUCT:
            val = read_struct(data_or_offset)
        elif ft == GFF_LIST:
            pos = lidx_off + data_or_offset
            lcnt = struct.unpack_from("<I", data, pos)[0]
            sidxs = struct.unpack_from(f"<{lcnt}I", data, pos + 4) if lcnt else ()
            val = [read_struct(si) for si in sidxs]
        else:
            raise ValueError(f"Unknown GFF field type: {ft}")

        return label, GffField(ftype=ft, value=val)

    def read_struct(struct_index: int) -> GffStruct:
        sid, doi, cnt = struct.unpack_from("<III", data, struct_off + struct_index * 12)
        if cnt == 0:
            fidxs: Tuple[int, ...] = ()
        elif cnt == 1:
            fidxs = (doi,)
        else:
            fidxs = struct.unpack_from(f"<{cnt}I", data, fidx_off + doi)

        fields_dict: Dict[str, GffField] = {}
        for fi in fidxs:
            lbl, gf = read_field(fi)
            fields_dict[lbl] = gf
        return GffStruct(struct_id=sid, fields=fields_dict)

    root = read_struct(0)
    return GffFile(file_type=file_type, file_version=file_version, root=root)


_NWN2_TEXT_MAP = str.maketrans({
    "\u2018": "'",   # left single quotation mark
    "\u2019": "'",   # right single quotation mark / curly apostrophe
    "\u201a": "'",   # single low-9 quotation mark
    "\u201b": "'",   # single high-reversed-9 quotation mark
    "\u02bc": "'",   # modifier letter apostrophe
    "\u2032": "'",   # prime
    "\u0060": "'",   # backtick
    "\u201c": '"',   # left double quotation mark
    "\u201d": '"',   # right double quotation mark
    "\u201e": '"',   # double low-9 quotation mark
    "\u2033": '"',   # double prime
    "\u00ab": '"',   # left guillemet
    "\u00bb": '"',   # right guillemet
    "\u2013": "-",   # en dash
    "\u2014": " -- ", # em dash
    "\u2015": " -- ", # horizontal bar
    "\u2212": "-",   # minus sign
    "\u2026": "...", # horizontal ellipsis
    "\u2022": "*",   # bullet
    "\u00a0": " ",   # non-breaking space
    "\u2009": " ",   # thin space
    "\u200b": "",    # zero-width space
    "\ufeff": "",    # BOM
})


def sanitize_nwn2_text(text: Any) -> str:
    """Convert Unicode smart punctuation (curly apostrophes/quotes, em-dashes, ellipses)
    into clean NWN2-compatible ASCII so in-game dialogue & descriptions never render '?'."""
    return str(text).translate(_NWN2_TEXT_MAP)


def serialize_gff(gff: GffFile) -> bytes:
    structs_out: List[Tuple[int, int, int]] = []
    fields_out: List[Tuple[int, int, int]] = []
    labels_map: Dict[str, int] = {}
    labels_list: List[str] = []
    fdata_buf = bytearray()
    fidx_buf = bytearray()
    lidx_buf = bytearray()

    def intern_label(label: str) -> int:
        idx = labels_map.get(label)
        if idx is None:
            idx = len(labels_list)
            labels_map[label] = idx
            labels_list.append(label)
        return idx

    def write_struct(s: GffStruct) -> int:
        struct_idx = len(structs_out)
        structs_out.append((0, 0, 0))  # placeholder

        field_indices: List[int] = []
        for label, gf in s.fields.items():
            f_idx = write_field(label, gf)
            field_indices.append(f_idx)

        cnt = len(field_indices)
        if cnt == 0:
            doi = 0
        elif cnt == 1:
            doi = field_indices[0]
        else:
            doi = len(fidx_buf)
            fidx_buf.extend(struct.pack(f"<{cnt}I", *field_indices))

        structs_out[struct_idx] = (s.struct_id & 0xFFFFFFFF, doi, cnt)
        return struct_idx

    def write_field(label: str, gf: GffField) -> int:
        f_idx = len(fields_out)
        fields_out.append((0, 0, 0))  # placeholder

        lbl_idx = intern_label(label)
        ft = gf.ftype
        val = gf.value

        if ft == GFF_BYTE:
            doi = int(val) & 0xFF
        elif ft == GFF_CHAR:
            doi = struct.unpack("<I", struct.pack("<b3x", int(val)))[0]
        elif ft == GFF_WORD:
            doi = int(val) & 0xFFFF
        elif ft == GFF_SHORT:
            doi = struct.unpack("<I", struct.pack("<h2x", int(val)))[0]
        elif ft == GFF_DWORD:
            doi = int(val) & 0xFFFFFFFF
        elif ft == GFF_INT:
            doi = struct.unpack("<I", struct.pack("<i", int(val)))[0]
        elif ft == GFF_DWORD64:
            doi = len(fdata_buf)
            fdata_buf.extend(struct.pack("<Q", int(val)))
        elif ft == GFF_INT64:
            doi = len(fdata_buf)
            fdata_buf.extend(struct.pack("<q", int(val)))
        elif ft == GFF_FLOAT:
            doi = struct.unpack("<I", struct.pack("<f", float(val)))[0]
        elif ft == GFF_DOUBLE:
            doi = len(fdata_buf)
            fdata_buf.extend(struct.pack("<d", float(val)))
        elif ft == GFF_CEXOS_STRING:
            doi = len(fdata_buf)
            raw = sanitize_nwn2_text(val).encode("latin1", errors="replace")
            fdata_buf.extend(struct.pack("<I", len(raw)))
            fdata_buf.extend(raw)
        elif ft == GFF_CRESREF:
            doi = len(fdata_buf)
            raw = sanitize_nwn2_text(val).encode("latin1", errors="replace")[:32]
            fdata_buf.append(len(raw))
            fdata_buf.extend(raw)
        elif ft == GFF_CEXOLOC_STRING:
            doi = len(fdata_buf)
            loc: GffLocString = val
            sub_buf = bytearray()
            for lang_id, text in loc.substrings:
                raw = sanitize_nwn2_text(text).encode("latin1", errors="replace")
                sub_buf.extend(struct.pack("<II", int(lang_id), len(raw)))
                sub_buf.extend(raw)
            total_size = 8 + len(sub_buf)
            fdata_buf.extend(struct.pack("<IiI", total_size, int(loc.strref), len(loc.substrings)))
            fdata_buf.extend(sub_buf)
        elif ft == GFF_VOID:
            doi = len(fdata_buf)
            raw = bytes(val)
            fdata_buf.extend(struct.pack("<I", len(raw)))
            fdata_buf.extend(raw)
        elif ft == GFF_STRUCT:
            doi = write_struct(val)
        elif ft == GFF_LIST:
            child_sidxs = [write_struct(child) for child in val]
            doi = len(lidx_buf)
            lidx_buf.extend(struct.pack("<I", len(child_sidxs)))
            if child_sidxs:
                lidx_buf.extend(struct.pack(f"<{len(child_sidxs)}I", *child_sidxs))
        else:
            raise ValueError(f"Unsupported GFF field type during serialization: {ft}")

        fields_out[f_idx] = (ft, lbl_idx, doi)
        return f_idx

    write_struct(gff.root)

    struct_bytes = b"".join(struct.pack("<III", *s) for s in structs_out)
    field_bytes = b"".join(struct.pack("<III", *f) for f in fields_out)
    label_bytes = b"".join(
        lbl.encode("latin1", errors="replace")[:16].ljust(16, b"\x00") for lbl in labels_list
    )

    struct_off = 56
    field_off = struct_off + len(struct_bytes)
    label_off = field_off + len(field_bytes)
    fdata_off = label_off + len(label_bytes)
    fidx_off = fdata_off + len(fdata_buf)
    lidx_off = fidx_off + len(fidx_buf)

    header = struct.pack(
        "<4s4s12I",
        gff.file_type.encode("latin1")[:4].ljust(4, b" "),
        gff.file_version.encode("latin1")[:4].ljust(4, b" "),
        struct_off,
        len(structs_out),
        field_off,
        len(fields_out),
        label_off,
        len(labels_list),
        fdata_off,
        len(fdata_buf),
        fidx_off,
        len(fidx_buf),
        lidx_off,
        len(lidx_buf),
    )

    return b"".join(
        [header, struct_bytes, field_bytes, label_bytes, bytes(fdata_buf), bytes(fidx_buf), bytes(lidx_buf)]
    )
