pub mod constants;
pub mod error;
pub mod instructions;
pub mod state;

use anchor_lang::prelude::*;

pub use constants::*;
pub use instructions::*;
pub use state::*;

declare_id!("H2gnbYgQnEfvuUcVZez3rpbe496XxHcWa14iXEg5fgLL");

/// Humbral: verified human curators, their verified handles, timestamped
/// commitments of what they curate, and an on-chain signal score.
#[program]
pub mod humbral {
    use super::*;

    pub fn initialize_config(ctx: Context<InitializeConfig>, attestor: Pubkey) -> Result<()> {
        instructions::initialize_config::handle_initialize_config(ctx, attestor)
    }

    pub fn set_attestor(ctx: Context<SetAttestor>, attestor: Pubkey) -> Result<()> {
        instructions::initialize_config::handle_set_attestor(ctx, attestor)
    }

    pub fn register_curator(
        ctx: Context<RegisterCurator>,
        human_id: [u8; 32],
        proof_kind: u8,
        name: String,
    ) -> Result<()> {
        instructions::register_curator::handle_register_curator(ctx, human_id, proof_kind, name)
    }

    pub fn link_handle(ctx: Context<LinkHandle>, platform: u8, handle: String) -> Result<()> {
        instructions::link_handle::handle_link_handle(ctx, platform, handle)
    }

    pub fn commit_batch(
        ctx: Context<CommitBatch>,
        merkle_root: [u8; 32],
        item_count: u32,
        topic_mask: u16,
        section: u8,
    ) -> Result<()> {
        instructions::commit_batch::handle_commit_batch(ctx, merkle_root, item_count, topic_mask, section)
    }

    pub fn record_signal(ctx: Context<RecordSignal>, delta: SignalDelta) -> Result<()> {
        instructions::record_signal::handle_record_signal(ctx, delta)
    }
}
