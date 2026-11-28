use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::HumbralError,
    state::{Batch, Curator},
};

#[derive(Accounts)]
pub struct CommitBatch<'info> {
    pub wallet: Signer<'info>,
    /// Pays rent + fees (Humbral sponsors this so users never need SOL).
    #[account(mut)]
    pub payer: Signer<'info>,
    #[account(mut, seeds = [CURATOR_SEED, wallet.key().as_ref()], bump = curator.bump, has_one = wallet)]
    pub curator: Account<'info, Curator>,
    #[account(
        init,
        payer = payer,
        space = 8 + Batch::INIT_SPACE,
        seeds = [BATCH_SEED, curator.key().as_ref(), &curator.batch_count.to_le_bytes()],
        bump
    )]
    pub batch: Account<'info, Batch>,
    pub system_program: Program<'info, System>,
}

pub fn handle_commit_batch(
    ctx: Context<CommitBatch>,
    merkle_root: [u8; 32],
    item_count: u32,
    topic_mask: u16,
    section: u8,
) -> Result<()> {
    require!(item_count > 0, HumbralError::EmptyBatch);

    let curator = &mut ctx.accounts.curator;
    let b = &mut ctx.accounts.batch;
    b.curator = curator.key();
    b.index = curator.batch_count;
    b.merkle_root = merkle_root;
    b.item_count = item_count;
    b.topic_mask = topic_mask;
    b.section = section.min(1);
    b.created_at = Clock::get()?.unix_timestamp;
    b.bump = ctx.bumps.batch;

    curator.batch_count = curator.batch_count.checked_add(1).ok_or(HumbralError::Overflow)?;
    curator.item_count = curator
        .item_count
        .checked_add(item_count as u64)
        .ok_or(HumbralError::Overflow)?;

    emit!(BatchCommitted { curator: curator.key(), index: b.index, merkle_root, item_count });
    Ok(())
}

#[event]
pub struct BatchCommitted {
    pub curator: Pubkey,
    pub index: u32,
    pub merkle_root: [u8; 32],
    pub item_count: u32,
}
