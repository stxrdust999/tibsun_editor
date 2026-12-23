//! Parser CST/AST resiliente para arquivos INI de Tiberian Sun / Firestorm
//! (`rules.ini`, `art.ini`, `firestrm.ini`, `artfs.ini`, `sound.ini`) com preservação
//! 100% fiel de comentários, linhas em branco e ordem original.

pub mod ast;
pub mod parser;
pub mod sequences;

pub use ast::{IniDocument, IniLine, IniSectionSpan};
pub use sequences::{
    extract_art_frame_references, extract_infantry_sequences, parse_infantry_sequence_line,
    ArtFrameRange, ArtReferenceKind, SequenceEntry,
};

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn roundtrip_preserves_comments_blank_lines_and_crlf() {
        let input = concat!(
            "; Header comment\r\n",
            "\r\n",
            "[General] ; section inline comment\r\n",
            "Name=Tiberian Sun ; game title\r\n",
            "  IndentedKey=42\r\n",
            "MalformedLineWithoutEquals\r\n",
            "\r\n",
            "[InfantryTypes]\r\n",
            "+=E1 ; append syntax\r\n",
            "1=E2\r\n",
        );

        let doc = IniDocument::parse(input);
        assert_eq!(doc.to_text(), input);
        assert_eq!(doc.section_names(), vec!["General", "InfantryTypes"]);
        assert_eq!(doc.sections.len(), 2);
        assert_eq!(doc.sections[0].start_line, 3);
        assert_eq!(doc.sections[0].end_line, 7);
        assert_eq!(doc.sections[1].start_line, 8);
        assert_eq!(doc.sections[1].end_line, 10);
    }

    #[test]
    fn roundtrip_preserves_lf_and_missing_trailing_newline() {
        let input = "[E1]\nStrength=125\nCost=120 ; no trailing newline";
        let doc = IniDocument::parse(input);
        assert_eq!(doc.to_text(), input);
        assert_eq!(doc.get("e1", "strength"), Some("125"));
        assert_eq!(doc.get("E1", "COST"), Some("120"));
    }

    #[test]
    fn lookup_is_case_insensitive_and_supports_append_syntax() {
        let input = concat!(
            "[BuildingTypes]\r\n",
            "0=GAPOWR\r\n",
            "+=GAREFN ; Firestorm append\r\n",
            "Extra+=MYBLDG\r\n",
        );

        let doc = IniDocument::parse(input);
        assert_eq!(doc.get("buildingtypes", "0"), Some("GAPOWR"));
        assert_eq!(doc.get("BUILDINGTYPES", "extra"), Some("MYBLDG"));

        let entries = doc.section_entries("buildingtypes");
        assert_eq!(entries.len(), 3);
        assert_eq!(entries[0], ("0", "GAPOWR", 2));
        assert_eq!(entries[1], ("", "GAREFN", 3));
        assert_eq!(entries[2], ("Extra", "MYBLDG", 4));

        match &doc.lines[2] {
            IniLine::KeyValue {
                is_append,
                inline_comment,
                ..
            } => {
                assert!(*is_append);
                assert_eq!(inline_comment.as_deref(), Some("; Firestorm append"));
            }
            other => panic!("esperava KeyValue, obteve {other:?}"),
        }
    }

    #[test]
    fn set_updates_existing_key_preserving_inline_comment_and_inserts_missing() {
        let input = concat!(
            "[E1]\r\n",
            "Strength=125 ; base hp\r\n",
            "Cost=120\r\n",
            "\r\n",
            "[E2]\r\n",
            "Strength=150\r\n",
        );

        let mut doc = IniDocument::parse(input);
        doc.set("e1", "strength", "200");
        doc.set("E1", "Speed", "5");
        doc.set("NewUnit", "Strength", "300");

        assert_eq!(doc.get("E1", "Strength"), Some("200"));
        assert_eq!(doc.get("E1", "Speed"), Some("5"));
        assert_eq!(doc.get("NewUnit", "Strength"), Some("300"));

        let serialized = doc.to_text();
        assert!(serialized.contains("Strength=200 ; base hp\r\n"));
        assert!(serialized.contains("Cost=120\r\nSpeed=5\r\n\r\n[E2]\r\n"));
        assert!(serialized.ends_with("[NewUnit]\r\nStrength=300\r\n"));
    }

    #[test]
    fn parse_infantry_sequence_lines_and_max_frame_calculation() {
        let ready = parse_infantry_sequence_line("Ready", "0,1,1", 10).unwrap();
        assert_eq!(ready.name, "Ready");
        assert_eq!(ready.start, 0);
        assert_eq!(ready.count, 1);
        assert_eq!(ready.facing_stride, 1);
        assert_eq!(ready.max_frame(), 8);

        let walk = parse_infantry_sequence_line("Walk", "8,6,6", 11).unwrap();
        assert_eq!(walk.max_frame(), 56);

        let fire_up = parse_infantry_sequence_line("FireUp", "164,6,6,N", 12).unwrap();
        assert_eq!(fire_up.start, 164);
        assert_eq!(fire_up.count, 6);
        assert_eq!(fire_up.facing_stride, 6);
        assert_eq!(fire_up.max_frame(), 212);

        let die = parse_infantry_sequence_line("Die1", "134,15,0", 13).unwrap();
        assert_eq!(die.max_frame(), 149);

        assert!(parse_infantry_sequence_line("Invalid", "10,20", 14).is_none());
        assert!(parse_infantry_sequence_line("Invalid", "abc,1,1", 15).is_none());
    }

    #[test]
    fn extract_art_frame_references_from_art_ini_section() {
        let input = concat!(
            "[GAPOWR]\r\n",
            "Image=GAPOWR\r\n",
            "Cameo=POWRICON\r\n",
            "Buildup=GAPOWRMK\r\n",
            "Shadow=yes\r\n",
            "Voxel=no\r\n",
            "Sequence=E1Sequence\r\n",
            "Start=0\r\n",
            "Length=12\r\n",
            "LoopStart=4\r\n",
            "LoopEnd=10\r\n",
            "ActiveAnimStart=12\r\n",
            "ActiveAnimLength=8\r\n",
            "ActiveAnimTwoStart=20\r\n",
            "ActiveAnimTwoLength=6\r\n",
        );

        let doc = IniDocument::parse(input);
        let refs = extract_art_frame_references(&doc, "gapowr");

        assert!(refs
            .iter()
            .any(|item| item.kind == ArtReferenceKind::Image && item.value.as_deref() == Some("GAPOWR")));
        assert!(refs
            .iter()
            .any(|item| item.kind == ArtReferenceKind::Cameo && item.value.as_deref() == Some("POWRICON")));
        assert!(refs
            .iter()
            .any(|item| item.kind == ArtReferenceKind::Buildup && item.value.as_deref() == Some("GAPOWRMK")));
        assert!(refs
            .iter()
            .any(|item| item.kind == ArtReferenceKind::Shadow && item.value.as_deref() == Some("yes")));
        assert!(refs
            .iter()
            .any(|item| item.kind == ArtReferenceKind::Voxel && item.value.as_deref() == Some("no")));
        assert!(refs
            .iter()
            .any(|item| item.kind == ArtReferenceKind::Sequence && item.value.as_deref() == Some("E1Sequence")));

        let frame_range = refs
            .iter()
            .find(|item| item.kind == ArtReferenceKind::FrameRange)
            .expect("deve extrair Start/Length");
        assert_eq!(frame_range.start_frame, Some(0));
        assert_eq!(frame_range.frame_count, Some(12));
        assert_eq!(frame_range.max_frame, Some(12));

        let loop_range = refs
            .iter()
            .find(|item| item.kind == ArtReferenceKind::LoopRange)
            .expect("deve extrair LoopStart/LoopEnd");
        assert_eq!(loop_range.start_frame, Some(4));
        assert_eq!(loop_range.max_frame, Some(10));

        let active_ranges: Vec<&ArtFrameRange> = refs
            .iter()
            .filter(|item| item.kind == ArtReferenceKind::ActiveAnimRange)
            .collect();
        assert_eq!(active_ranges.len(), 2);
        assert_eq!(active_ranges[0].max_frame, Some(20));
        assert_eq!(active_ranges[1].max_frame, Some(26));
    }
}
