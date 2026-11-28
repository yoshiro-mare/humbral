use anchor_lang::prelude::*;

#[error_code]
pub enum HumbralError {
    #[msg("Signer is not the Humbral attestor")]
    InvalidAttestor,
    #[msg("Signer is not the config admin")]
    InvalidAdmin,
    #[msg("Unknown human-proof kind")]
    InvalidProofKind,
    #[msg("Unknown platform")]
    InvalidPlatform,
    #[msg("Handle must be 1-32 bytes")]
    InvalidHandle,
    #[msg("Display name must be 1-32 bytes")]
    InvalidName,
    #[msg("Batch must contain at least one item")]
    EmptyBatch,
    #[msg("Arithmetic overflow")]
    Overflow,
}
