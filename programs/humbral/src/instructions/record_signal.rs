use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::HumbralError,
    state::{Config, Curator},
};

/// Signal weights for the leaderboard score.
pub const W_UNLOCK: u64 = 10;
pub const W_AGENT_CALL: u64 = 3;
pub const W_ADOPTION: u64 = 25;
pub const W_DEEP_CUT: u64 = 50;

#[derive(Accounts)]
pub struct RecordSignal<'info> {
    pub attestor: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = attestor @ HumbralError::InvalidAttestor)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [CURATOR_SEED, curator.wallet.as_ref()], bump = curator.bump)]
    pub curator: Account<'info, Curator>,
}

#[derive(AnchorSerialize, AnchorDeserialize, Clone, Copy, Default)]
pub struct SignalDelta {
    pub unlocks: u32,
    pub agent_calls: u32,
    pub adoptions: u32,
    pub deep_cuts: u32,
    pub earned_usdc: u64,
}

pub fn handle_record_signal(ctx: Context<RecordSignal>, d: SignalDelta) -> Result<()> {
    let c = &mut ctx.accounts.curator;
    let add = |a: u64, b: u64| a.checked_add(b).ok_or(error!(HumbralError::Overflow));
    c.unlocks = add(c.unlocks, d.unlocks as u64)?;
    c.agent_calls = add(c.agent_calls, d.agent_calls as u64)?;
    c.adoptions = add(c.adoptions, d.adoptions as u64)?;
    c.deep_cuts = add(c.deep_cuts, d.deep_cuts as u64)?;
    c.earned_usdc = add(c.earned_usdc, d.earned_usdc)?;
    let points = (d.unlocks as u64) * W_UNLOCK
        + (d.agent_calls as u64) * W_AGENT_CALL
        + (d.adoptions as u64) * W_ADOPTION
        + (d.deep_cuts as u64) * W_DEEP_CUT;
    c.signal_score = add(c.signal_score, points)?;

    emit!(SignalRecorded { curator: c.key(), points, score: c.signal_score });
    Ok(())
}

#[event]
pub struct SignalRecorded {
    pub curator: Pubkey,
    pub points: u64,
    pub score: u64,
}
