use super::{DitherMode, Palette, Rgb, TS_REMAP_END, TS_REMAP_START};

/// Quantiza pixels RGBA8888 para índices da paleta, mantendo `alpha < 128` como índice `0`.
pub(super) fn quantize_rgba(
    palette: &Palette,
    rgba: &[u8],
    width: u32,
    height: u32,
    dither: DitherMode,
    lock_remap: bool,
) -> Vec<u8> {
    let pixel_count = (width as usize).saturating_mul(height as usize);
    let mut output = vec![0u8; pixel_count];

    if pixel_count == 0 {
        return output;
    }

    match dither {
        DitherMode::None => {
            for (index, slot) in output.iter_mut().enumerate().take(pixel_count) {
                let offset = index * 4;
                if offset + 3 >= rgba.len() {
                    break;
                }
                if rgba[offset + 3] < 128 {
                    *slot = 0;
                    continue;
                }
                *slot = find_nearest_index(
                    palette,
                    rgba[offset] as i32,
                    rgba[offset + 1] as i32,
                    rgba[offset + 2] as i32,
                    lock_remap,
                );
            }
        }
        DitherMode::FloydSteinberg => {
            let width_usize = width as usize;
            let height_usize = height as usize;

            let mut working_rgb = vec![[0.0f32; 3]; pixel_count];
            let mut opaque_mask = vec![false; pixel_count];

            for index in 0..pixel_count {
                let offset = index * 4;
                if offset + 3 >= rgba.len() {
                    break;
                }
                if rgba[offset + 3] >= 128 {
                    opaque_mask[index] = true;
                    working_rgb[index] = [
                        rgba[offset] as f32,
                        rgba[offset + 1] as f32,
                        rgba[offset + 2] as f32,
                    ];
                }
            }

            for y in 0..height_usize {
                for x in 0..width_usize {
                    let index = y * width_usize + x;
                    if !opaque_mask[index] {
                        output[index] = 0;
                        continue;
                    }

                    let target_r = working_rgb[index][0].round().clamp(0.0, 255.0);
                    let target_g = working_rgb[index][1].round().clamp(0.0, 255.0);
                    let target_b = working_rgb[index][2].round().clamp(0.0, 255.0);

                    let palette_index = find_nearest_index(
                        palette,
                        target_r as i32,
                        target_g as i32,
                        target_b as i32,
                        lock_remap,
                    );
                    output[index] = palette_index;

                    let chosen: Rgb = palette.colors[palette_index as usize];
                    let error_r = target_r - chosen.r as f32;
                    let error_g = target_g - chosen.g as f32;
                    let error_b = target_b - chosen.b as f32;

                    // Propaga o erro de quantização apenas para vizinhos opacos (kernel Floyd-Steinberg).
                    diffuse_error(
                        &mut working_rgb,
                        &opaque_mask,
                        width_usize,
                        height_usize,
                        x + 1,
                        y,
                        error_r,
                        error_g,
                        error_b,
                        7.0 / 16.0,
                    );
                    if x > 0 {
                        diffuse_error(
                            &mut working_rgb,
                            &opaque_mask,
                            width_usize,
                            height_usize,
                            x - 1,
                            y + 1,
                            error_r,
                            error_g,
                            error_b,
                            3.0 / 16.0,
                        );
                    }
                    diffuse_error(
                        &mut working_rgb,
                        &opaque_mask,
                        width_usize,
                        height_usize,
                        x,
                        y + 1,
                        error_r,
                        error_g,
                        error_b,
                        5.0 / 16.0,
                    );
                    diffuse_error(
                        &mut working_rgb,
                        &opaque_mask,
                        width_usize,
                        height_usize,
                        x + 1,
                        y + 1,
                        error_r,
                        error_g,
                        error_b,
                        1.0 / 16.0,
                    );
                }
            }
        }
    }

    output
}

/// Busca o índice `1..=255` mais próximo da cor alvo pela distância euclidiana quadrática em RGB.
fn find_nearest_index(
    palette: &Palette,
    target_r: i32,
    target_g: i32,
    target_b: i32,
    lock_remap: bool,
) -> u8 {
    let mut best_index: u8 = 1;
    let mut best_distance: i32 = i32::MAX;

    for index in 1..256usize {
        if lock_remap && (TS_REMAP_START..=TS_REMAP_END).contains(&index) {
            continue;
        }

        let color = palette.colors[index];
        let delta_r = target_r - color.r as i32;
        let delta_g = target_g - color.g as i32;
        let delta_b = target_b - color.b as i32;
        let distance = delta_r * delta_r + delta_g * delta_g + delta_b * delta_b;

        if distance < best_distance {
            best_distance = distance;
            best_index = index as u8;
            if distance == 0 {
                break;
            }
        }
    }

    best_index
}

#[allow(clippy::too_many_arguments)]
fn diffuse_error(
    working_rgb: &mut [[f32; 3]],
    opaque_mask: &[bool],
    width: usize,
    height: usize,
    x: usize,
    y: usize,
    error_r: f32,
    error_g: f32,
    error_b: f32,
    weight: f32,
) {
    if x >= width || y >= height {
        return;
    }
    let neighbor_index = y * width + x;
    if !opaque_mask[neighbor_index] {
        return;
    }
    working_rgb[neighbor_index][0] += error_r * weight;
    working_rgb[neighbor_index][1] += error_g * weight;
    working_rgb[neighbor_index][2] += error_b * weight;
}
