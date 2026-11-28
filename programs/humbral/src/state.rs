use anchor_lang::prelude::*;

use crate::constants::*;

/// Global settings: who may co-sign human/handle attestations and record signal.
#[account]
#[derive(InitSpace)]
pub struct Config {
    pub admin: Pubkey,
    pub attestor: Pubkey,
    pub curator_count: u64,
    pub bump: u8,
}

/// One verified human curator.
#[account]
#[derive(InitSpace)]
pub struct Curator {
    pub wallet: Pubkey,
    /// SGT mint or World ID nullifier hash — unique per human.
    pub human_id: [u8; 32],
    pub proof_kind: u8,
    #[max_len(MAX_NAME_LEN)]
    pub name: String,
    pub handle_count: u8,
    pub batch_count: u32,
    pub item_count: u64,
    /// Gamified reputation: paid unlocks, agent calls, adoptions, deep cuts.
    pub signal_score: u64,
    pub unlocks: u64,
    pub agent_calls: u64,
    pub adoptions: u64,
    pub deep_cuts: u64,
    /// USDC earned through x402, in base units (6 decimals).
    pub earned_usdc: u64,
    pub created_at: i64,
    pub bump: u8,
}

/// Reverse index guaranteeing one curator per human.
#[account]
#[derive(InitSpace)]
pub struct HumanRecord {
    pub curator: Pubkey,
    pub bump: u8,
}

/// A verified social handle owned by a curator. PDA uniqueness stops two
/// curators from claiming the same account.
#[account]
#[derive(InitSpace)]
pub struct Handle {
    pub curator: Pubkey,
    pub platform: u8,
    #[max_len(MAX_HANDLE_LEN)]
    pub handle: String,
    pub verified_at: i64,
    pub bump: u8,
}

/// A timestamped commitment to one import of curated items.
#[account]
#[derive(InitSpace)]
pub struct Batch {
    pub curator: Pubkey,
    pub index: u32,
    /// Merkle root over the item hashes (url + topic + note).
    pub merkle_root: [u8; 32],
    pub item_count: u32,
    /// Bitmask of topics present in the batch.
    pub topic_mask: u16,
    /// 0 = section "slice of the internet", 1 = section "creations".
    pub section: u8,
    pub created_at: i64,
    pub bump: u8,
}
