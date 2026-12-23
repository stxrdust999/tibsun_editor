use super::codec::crop_to_bounding_box;
use super::{ShpCompression, ShpFile, ShpFrame};

/// Índice padrão de pixel de sombra nos sprites de Tiberian Sun / Firestorm.
pub const TS_SHADOW_PALETTE_INDEX: u8 = 1;

/// Detecta se o SHP segue a convenção de sombras pareadas de Tiberian Sun:
/// número par de frames (`>= 2`), onde a segunda metade contém frames de sombra
/// (apenas pixels transparentes `0` e sombra `1`, com ao menos um frame de sombra não vazio).
pub fn has_paired_shadows(shp: &ShpFile) -> bool {
    let total_frames = shp.frames.len();
    if total_frames < 2 || !total_frames.is_multiple_of(2) {
        return false;
    }

    let half = total_frames / 2;
    let shadow_half = &shp.frames[half..];
    let mut has_any_shadow_pixel = false;

    for frame in shadow_half {
        if frame.is_empty() {
            continue;
        }
        for &pixel in &frame.pixels {
            if pixel == TS_SHADOW_PALETTE_INDEX {
                has_any_shadow_pixel = true;
            } else if pixel != 0 {
                return false;
            }
        }
    }

    has_any_shadow_pixel
}

/// Retorna o índice do frame de sombra correspondente a `frame_index` em um SHP pareado.
/// Retorna `None` se `total_frames` for ímpar, `< 2`, ou se `frame_index` já estiver na metade de sombras.
pub fn shadow_frame_index(frame_index: usize, total_frames: usize) -> Option<usize> {
    if total_frames < 2 || !total_frames.is_multiple_of(2) {
        return None;
    }

    let half = total_frames / 2;
    if frame_index < half {
        Some(frame_index + half)
    } else {
        None
    }
}

/// Gera um frame de sombra isométrica projetada para Tiberian Sun a partir de um frame de sprite.
/// A projeção achata a silhueta verticalmente (fator 0.5) e aplica cisalhamento horizontal
/// simulando a iluminação isométrica padrão do jogo, usando o índice de sombra `1`.
pub fn generate_isometric_shadow(
    frame: &ShpFrame,
    canvas_width: u16,
    canvas_height: u16,
) -> ShpFrame {
    if frame.is_empty() || canvas_width == 0 || canvas_height == 0 {
        return ShpFrame::empty();
    }

    let canvas_w = canvas_width as usize;
    let canvas_h = canvas_height as usize;
    let mut shadow_canvas = vec![0u8; canvas_w * canvas_h];

    let frame_w = frame.width as usize;
    let frame_h = frame.height as usize;
    let anchor_y = (frame.y as usize) + frame_h.saturating_sub(1);

    for local_y in 0..frame_h {
        let row_start = local_y * frame_w;
        let source_y = (frame.y as usize) + local_y;
        let height_above_base = anchor_y.saturating_sub(source_y);

        // Projeção isométrica: achata altura pela metade e desloca para a direita conforme elevação.
        let projected_y = anchor_y.saturating_sub(height_above_base / 2);
        let shear_x = height_above_base / 2;

        if projected_y >= canvas_h {
            continue;
        }

        for local_x in 0..frame_w {
            if frame.pixels[row_start + local_x] == 0 {
                continue;
            }
            let projected_x = (frame.x as usize) + local_x + shear_x;
            if projected_x < canvas_w {
                shadow_canvas[projected_y * canvas_w + projected_x] = TS_SHADOW_PALETTE_INDEX;
            }
        }
    }

    match crop_to_bounding_box(&shadow_canvas, canvas_width, canvas_height) {
        Some(cropped) => ShpFrame {
            x: cropped.offset_x,
            y: cropped.offset_y,
            width: cropped.width,
            height: cropped.height,
            compression: ShpCompression::RleZero,
            radar_color: [0, 0, 0, 0],
            pixels: cropped.pixels,
        },
        None => ShpFrame::empty(),
    }
}
