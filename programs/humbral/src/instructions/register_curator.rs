use anchor_lang::prelude::*;

use crate::{
    constants::*,
    error::HumbralError,
    state::{Config, Curator, HumanRecord},
};

#[derive(Accounts)]
#[instruction(human_id: [u8; 32])]
pub struct RegisterCurator<'info> {
    pub wallet: Signer<'info>,
    /// Pays rent + fees (Humbral sponsors this so users never need SOL).
    #[account(mut)]
    pub payer: Signer<'info>,
    /// Backend that verified the World ID proof or Seeker Genesis Token.
    pub attestor: Signer<'info>,
    #[account(mut, seeds = [CONFIG_SEED], bump = config.bump, has_one = attestor @ HumbralError::InvalidAttestor)]
    pub config: Account<'info, Config>,
    #[account(init, payer = payer, space = 8 + Curator::INIT_SPACE, seeds = [CURATOR_SEED, wallet.key().as_ref()], bump)]
    pub curator: Account<'info, Curator>,
    /// Fails to init if this human already registered — one human, one curator.
    #[account(init, payer = payer, space = 8 + HumanRecord::INIT_SPACE, seeds = [HUMAN_SEED, human_id.as_ref()], bump)]
    pub human: Account<'info, HumanRecord>,
    pub system_program: Program<'info, System>,
}

pub fn handle_register_curator(
    ctx: Context<RegisterCurator>,
    human_id: [u8; 32],
    proof_kind: u8,
    name: String,
) -> Result<()> {
    require!(
        proof_kind == PROOF_WORLD_ID || proof_kind == PROOF_SEEKER_GENESIS,
        HumbralError::InvalidProofKind
    );
    require!(!name.is_empty() && name.len() <= MAX_NAME_LEN, HumbralError::InvalidName);

    let now = Clock::get()?.unix_timestamp;
    let curator = &mut ctx.accounts.curator;
    curator.wallet = ctx.accounts.wallet.key();
    curator.human_id = human_id;
    curator.proof_kind = proof_kind;
    curator.name = name;
    curator.created_at = now;
    curator.bump = ctx.bumps.curator;

    ctx.accounts.human.curator = curator.key();
    ctx.accounts.human.bump = ctx.bumps.human;

    let config = &mut ctx.accounts.config;
    config.curator_count = config.curator_count.checked_add(1).ok_or(HumbralError::Overflow)?;

    emit!(CuratorRegistered { curator: curator.key(), wallet: curator.wallet, proof_kind });
    Ok(())
}

#[event]
pub struct CuratorRegistered {
    pub curator: Pubkey,
    pub wallet: Pubkey,
    pub proof_kind: u8,
}
