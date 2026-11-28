use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::HumbralError,
    state::{Config, Curator, Handle},
};

#[derive(Accounts)]
#[instruction(platform: u8, handle: String)]
pub struct LinkHandle<'info> {
    pub wallet: Signer<'info>,
    /// Pays rent + fees (Humbral sponsors this so users never need SOL).
    #[account(mut)]
    pub payer: Signer<'info>,
    /// Backend that confirmed the verification code appears on the account.
    pub attestor: Signer<'info>,
    #[account(seeds = [CONFIG_SEED], bump = config.bump, has_one = attestor @ HumbralError::InvalidAttestor)]
    pub config: Account<'info, Config>,
    #[account(mut, seeds = [CURATOR_SEED, wallet.key().as_ref()], bump = curator.bump, has_one = wallet)]
    pub curator: Account<'info, Curator>,
    #[account(
        init,
        payer = payer,
        space = 8 + Handle::INIT_SPACE,
        seeds = [HANDLE_SEED, &[platform], handle.as_bytes()],
        bump
    )]
    pub handle_account: Account<'info, Handle>,
    pub system_program: Program<'info, System>,
}

pub fn handle_link_handle(ctx: Context<LinkHandle>, platform: u8, handle: String) -> Result<()> {
    require!(platform <= PLATFORM_MAX, HumbralError::InvalidPlatform);
    require!(!handle.is_empty() && handle.len() <= MAX_HANDLE_LEN, HumbralError::InvalidHandle);

    let h = &mut ctx.accounts.handle_account;
    h.curator = ctx.accounts.curator.key();
    h.platform = platform;
    h.handle = handle;
    h.verified_at = Clock::get()?.unix_timestamp;
    h.bump = ctx.bumps.handle_account;

    let c = &mut ctx.accounts.curator;
    c.handle_count = c.handle_count.checked_add(1).ok_or(HumbralError::Overflow)?;
    Ok(())
}
