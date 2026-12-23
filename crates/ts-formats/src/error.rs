use thiserror::Error;

/// Erros de leitura, decodificação, codificação e manipulação dos formatos binários de Tiberian Sun.
#[derive(Debug, Error)]
pub enum FormatError {
    /// Falha de entrada/saída ao ler ou gravar arquivos ou streams binários.
    #[error("erro de I/O: {0}")]
    Io(#[from] std::io::Error),

    /// Cabeçalho binário ausente, truncado ou com assinatura inválida.
    #[error("cabeçalho inválido: {0}")]
    InvalidHeader(String),

    /// Dados binários corrompidos, truncados ou fora dos limites esperados.
    #[error("dados inválidos: {0}")]
    InvalidData(String),

    /// Tipo de compressão não suportado pelo formato.
    #[error("compressão não suportada: {0}")]
    UnsupportedCompression(u8),

    /// Paleta com tamanho, formato ou valores fora da especificação.
    #[error("paleta inválida: {0}")]
    InvalidPalette(String),

    /// Arquivo MIX malformado ou fora da especificação Tiberian Sun.
    #[error("arquivo MIX inválido: {0}")]
    InvalidMix(String),

    /// Falha na criptografia RSA/Blowfish usada em cabeçalhos MIX criptografados.
    #[error("erro criptográfico: {0}")]
    CryptoError(String),

    /// Falha na decodificação ou codificação de imagem externa (ex.: PNG).
    #[error("erro de imagem: {0}")]
    ImageError(#[from] image::ImageError),

    /// Entrada ou índice solicitado não encontrado no arquivo.
    #[error("entrada não encontrada: {0}")]
    EntryNotFound(String),
}

/// Alias padrão de resultado para operações da crate `ts-formats`.
pub type Result<T> = std::result::Result<T, FormatError>;
