use {
    anchor_lang::{
        prelude::Pubkey,
        solana_program::{instruction::Instruction, system_program},
        AccountDeserialize, InstructionData, ToAccountMetas,
    },
    humbral::{accounts as acc, instruction as ix, state, SignalDelta},
    litesvm::LiteSVM,
    solana_keypair::Keypair,
    solana_message::{Message, VersionedMessage},
    solana_signer::Signer,
    solana_transaction::versioned::VersionedTransaction,
};

fn pda(seeds: &[&[u8]]) -> Pubkey {
    Pubkey::find_program_address(seeds, &humbral::id()).0
}

fn send(svm: &mut LiteSVM, ixn: Instruction, payer: &Keypair, signers: &[&Keypair]) -> bool {
    let bh = svm.latest_blockhash();
    let msg = Message::new_with_blockhash(&[ixn], Some(&payer.pubkey()), &bh);
    let tx = VersionedTransaction::try_new(VersionedMessage::Legacy(msg), signers).unwrap();
    let ok = svm.send_transaction(tx).is_ok();
    svm.expire_blockhash();
    ok
}

fn read<T: AccountDeserialize>(svm: &LiteSVM, k: &Pubkey) -> T {
    let a = svm.get_account(k).unwrap();
    T::try_deserialize(&mut a.data.as_slice()).unwrap()
}

fn setup() -> (LiteSVM, Keypair, Keypair, Pubkey) {
    let mut svm = LiteSVM::new();
    let bytes = include_bytes!(concat!(env!("CARGO_TARGET_TMPDIR"), "/../deploy/humbral.so"));
    svm.add_program(humbral::id(), bytes).unwrap();
    let admin = Keypair::new();
    let attestor = Keypair::new();
    svm.airdrop(&admin.pubkey(), 10_000_000_000).unwrap();
    svm.airdrop(&attestor.pubkey(), 1_000_000_000).unwrap();
    let config = pda(&[b"config"]);
    let i = Instruction::new_with_bytes(
        humbral::id(),
        &ix::InitializeConfig { attestor: attestor.pubkey() }.data(),
        acc::InitializeConfig { admin: admin.pubkey(), config, system_program: system_program::ID }
            .to_account_metas(None),
    );
    assert!(send(&mut svm, i, &admin, &[&admin]));
    (svm, admin, attestor, config)
}

fn register(svm: &mut LiteSVM, wallet: &Keypair, attestor: &Keypair, config: Pubkey, human_id: [u8; 32]) -> bool {
    let i = Instruction::new_with_bytes(
        humbral::id(),
        &ix::RegisterCurator { human_id, proof_kind: 0, name: "maria".into() }.data(),
        acc::RegisterCurator {
            wallet: wallet.pubkey(),
            payer: wallet.pubkey(),
            attestor: attestor.pubkey(),
            config,
            curator: pda(&[b"curator", wallet.pubkey().as_ref()]),
            human: pda(&[b"human", human_id.as_ref()]),
            system_program: system_program::ID,
        }
        .to_account_metas(None),
    );
    send(svm, i, wallet, &[wallet, attestor])
}

#[test]
fn full_flow() {
    let (mut svm, _admin, attestor, config) = setup();
    let alice = Keypair::new();
    let bob = Keypair::new();
    let fake = Keypair::new();
    for k in [&alice, &bob] {
        svm.airdrop(&k.pubkey(), 2_000_000_000).unwrap();
    }
    let human = [7u8; 32];

    // Wrong attestor is rejected.
    assert!(!register(&mut svm, &alice, &fake, config, human));
    // Real attestor works.
    assert!(register(&mut svm, &alice, &attestor, config, human));
    // Same human cannot register a second curator.
    assert!(!register(&mut svm, &bob, &attestor, config, human));

    let curator = pda(&[b"curator", alice.pubkey().as_ref()]);

    // Link a handle; the same handle cannot be claimed twice.
    let link = |svm: &mut LiteSVM, w: &Keypair| {
        let i = Instruction::new_with_bytes(
            humbral::id(),
            &ix::LinkHandle { platform: 1, handle: "khaby.lame".into() }.data(),
            acc::LinkHandle {
                wallet: w.pubkey(),
                payer: w.pubkey(),
                attestor: attestor.pubkey(),
                config,
                curator: pda(&[b"curator", w.pubkey().as_ref()]),
                handle_account: pda(&[b"handle", &[1u8], b"khaby.lame"]),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        send(svm, i, w, &[w, &attestor])
    };
    assert!(link(&mut svm, &alice));
    assert!(register(&mut svm, &bob, &attestor, config, [8u8; 32]));
    assert!(!link(&mut svm, &bob));

    // Commit two batches.
    for n in 0u32..2 {
        let i = Instruction::new_with_bytes(
            humbral::id(),
            &ix::CommitBatch { merkle_root: [n as u8 + 1; 32], item_count: 12, topic_mask: 0b101, section: 0 }.data(),
            acc::CommitBatch {
                wallet: alice.pubkey(),
                payer: attestor.pubkey(),
                curator,
                batch: pda(&[b"batch", curator.as_ref(), &n.to_le_bytes()]),
                system_program: system_program::ID,
            }
            .to_account_metas(None),
        );
        assert!(send(&mut svm, i, &attestor, &[&attestor, &alice]));
    }

    // Record signal.
    let i = Instruction::new_with_bytes(
        humbral::id(),
        &ix::RecordSignal {
            delta: SignalDelta { unlocks: 2, agent_calls: 5, adoptions: 1, deep_cuts: 1, earned_usdc: 20_000 },
        }
        .data(),
        acc::RecordSignal { attestor: attestor.pubkey(), config, curator }.to_account_metas(None),
    );
    assert!(send(&mut svm, i, &attestor, &[&attestor]));

    let c: state::Curator = read(&svm, &curator);
    assert_eq!(c.handle_count, 1);
    assert_eq!(c.batch_count, 2);
    assert_eq!(c.item_count, 24);
    assert_eq!(c.signal_score, 2 * 10 + 5 * 3 + 25 + 50);
    assert_eq!(c.earned_usdc, 20_000);
    let cfg: state::Config = read(&svm, &config);
    assert_eq!(cfg.curator_count, 2);
}
