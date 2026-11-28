use anchor_lang::prelude::*;

#[constant]
pub const CONFIG_SEED: &[u8] = b"config";
#[constant]
pub const CURATOR_SEED: &[u8] = b"curator";
#[constant]
pub const HUMAN_SEED: &[u8] = b"human";
#[constant]
pub const HANDLE_SEED: &[u8] = b"handle";
#[constant]
pub const BATCH_SEED: &[u8] = b"batch";

pub const MAX_HANDLE_LEN: usize = 32;
pub const MAX_NAME_LEN: usize = 32;

/// Proof kinds for the human check.
pub const PROOF_WORLD_ID: u8 = 0;
pub const PROOF_SEEKER_GENESIS: u8 = 1;

/// Platforms a curator can link.
pub const PLATFORM_MAX: u8 = 7; // 0=x 1=tiktok 2=instagram 3=youtube 4=substack 5=web 6=pinterest 7=threads
