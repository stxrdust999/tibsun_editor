//! Tabela oficial de 36 normais do Tiberian Sun (`normal_type = 2`) e recálculo por vizinhança 3×3×3.

use super::VxlSection;

/// Tabela de 36 vetores normais unitários `[x, y, z]` usados na iluminação de voxels do Tiberian Sun.
pub const TS_NORMALS: [[f32; 3]; 36] = [
    // 6 direções cardinais (eixos ±Z, ±X, ±Y)
    [0.0, 0.0, 1.0],
    [0.0, 0.0, -1.0],
    [1.0, 0.0, 0.0],
    [-1.0, 0.0, 0.0],
    [0.0, 1.0, 0.0],
    [0.0, -1.0, 0.0],
    // 12 diagonais de aresta (±45° em dois eixos)
    [0.707_106_77, 0.707_106_77, 0.0],
    [-0.707_106_77, 0.707_106_77, 0.0],
    [0.707_106_77, -0.707_106_77, 0.0],
    [-0.707_106_77, -0.707_106_77, 0.0],
    [0.707_106_77, 0.0, 0.707_106_77],
    [-0.707_106_77, 0.0, 0.707_106_77],
    [0.707_106_77, 0.0, -0.707_106_77],
    [-0.707_106_77, 0.0, -0.707_106_77],
    [0.0, 0.707_106_77, 0.707_106_77],
    [0.0, -0.707_106_77, 0.707_106_77],
    [0.0, 0.707_106_77, -0.707_106_77],
    [0.0, -0.707_106_77, -0.707_106_77],
    // 8 diagonais de vértice (octantes completos)
    [0.577_350_26, 0.577_350_26, 0.577_350_26],
    [-0.577_350_26, 0.577_350_26, 0.577_350_26],
    [0.577_350_26, -0.577_350_26, 0.577_350_26],
    [-0.577_350_26, -0.577_350_26, 0.577_350_26],
    [0.577_350_26, 0.577_350_26, -0.577_350_26],
    [-0.577_350_26, 0.577_350_26, -0.577_350_26],
    [0.577_350_26, -0.577_350_26, -0.577_350_26],
    [-0.577_350_26, -0.577_350_26, -0.577_350_26],
    // 10 chanfros intermediários (hemisfério superior e inferior)
    [0.382_683_43, 0.0, 0.923_879_5],
    [-0.382_683_43, 0.0, 0.923_879_5],
    [0.0, 0.382_683_43, 0.923_879_5],
    [0.0, -0.382_683_43, 0.923_879_5],
    [0.923_879_5, 0.0, 0.382_683_43],
    [-0.923_879_5, 0.0, 0.382_683_43],
    [0.0, 0.923_879_5, 0.382_683_43],
    [0.0, -0.923_879_5, 0.382_683_43],
    [0.382_683_43, 0.0, -0.923_879_5],
    [-0.382_683_43, 0.0, -0.923_879_5],
];

/// Encontra o índice (`0..36`) em [`TS_NORMALS`] mais próximo do vetor fornecido via produto escalar.
pub fn find_nearest_normal_index(vector: [f32; 3]) -> u8 {
    let length_squared = vector[0] * vector[0] + vector[1] * vector[1] + vector[2] * vector[2];
    if length_squared <= 1e-8 {
        return 0;
    }

    let inv_length = length_squared.sqrt().recip();
    let nx = vector[0] * inv_length;
    let ny = vector[1] * inv_length;
    let nz = vector[2] * inv_length;

    let mut best_index = 0u8;
    let mut best_dot = f32::NEG_INFINITY;

    for (index, candidate) in TS_NORMALS.iter().enumerate() {
        let dot = nx * candidate[0] + ny * candidate[1] + nz * candidate[2];
        if dot > best_dot {
            best_dot = dot;
            best_index = index as u8;
        }
    }

    best_index
}

/// Recalcula o índice normal (`0..35`) de cada voxel da seção com base na vizinhança 3×3×3.
pub fn recalculate_section_normals(section: &mut VxlSection) {
    let cx = section.cx as usize;
    let cy = section.cy as usize;
    let cz = section.cz as usize;

    if cx == 0 || cy == 0 || cz == 0 || section.voxels.is_empty() {
        return;
    }

    // Mapa denso de ocupação para consulta O(1) durante a varredura da vizinhança 3×3×3.
    let stride_y = cx;
    let stride_z = cx * cy;
    let mut occupied = vec![false; stride_z * cz];

    for voxel in &section.voxels {
        let x = voxel.x as usize;
        let y = voxel.y as usize;
        let z = voxel.z as usize;
        if x < cx && y < cy && z < cz {
            occupied[x + y * stride_y + z * stride_z] = true;
        }
    }

    for voxel in &mut section.voxels {
        let vx = voxel.x as i32;
        let vy = voxel.y as i32;
        let vz = voxel.z as i32;

        let mut acc_x = 0.0f32;
        let mut acc_y = 0.0f32;
        let mut acc_z = 0.0f32;

        for dz in -1i32..=1 {
            for dy in -1i32..=1 {
                for dx in -1i32..=1 {
                    if dx == 0 && dy == 0 && dz == 0 {
                        continue;
                    }

                    let nx = vx + dx;
                    let ny = vy + dy;
                    let nz = vz + dz;

                    let is_occupied = nx >= 0
                        && ny >= 0
                        && nz >= 0
                        && (nx as usize) < cx
                        && (ny as usize) < cy
                        && (nz as usize) < cz
                        && occupied[(nx as usize) + (ny as usize) * stride_y + (nz as usize) * stride_z];

                    // Vizinhos vazios puxam a normal resultante para fora da superfície.
                    if !is_occupied {
                        let dist_sq = (dx * dx + dy * dy + dz * dz) as f32;
                        let weight = dist_sq.recip();
                        acc_x += dx as f32 * weight;
                        acc_y += dy as f32 * weight;
                        acc_z += dz as f32 * weight;
                    }
                }
            }
        }

        voxel.normal = find_nearest_normal_index([acc_x, acc_y, acc_z]);
    }

    section.normal_type = 2;
}
