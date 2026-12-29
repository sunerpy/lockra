//! One account shared with someone else from its revealed secret (「显示密钥和二维码…」): its
//! otpauth link copied by the app, or its QR code saved as a PNG, for [`crate::REVEAL_WINDOW`]
//! after the user proved to be at this device; never without that proof.

use super::*;

#[tokio::test(start_paused = true)]
async fn a_revealed_accounts_link_is_copied_and_cleared() {
    let mut h = Harness::unlocked().await;
    let id = h.core.add_uri(&otpauth("GitHub", "octocat", SECRET)).unwrap();
    let other = h.core.add_uri(&otpauth("AWS", "root", "MZXW6YTBOI")).unwrap();
    // Not before the proof.
    assert_eq!(code_err(h.core.copy_uri(id)), ErrorCode::RevealExpired);
    assert_eq!(h.clipboard.current(), None);
    let revealed = h.core.reveal(id, Some(pw(MASTER)), None).await.unwrap();
    h.notices();
    h.core.copy_uri(id).unwrap();
    assert_eq!(h.clipboard.current().as_deref(), Some(revealed.uri.as_str()));
    assert_eq!(h.clipboard.secret_writes.load(Ordering::SeqCst), 1, "with the platforms' do-not-keep hints");
    assert!(h.notices().contains(&Notice::UriCopied { entry_id: id, clear_after_s: Some(30) }));
    // Another account needs its own proof.
    assert_eq!(code_err(h.core.copy_uri(other)), ErrorCode::RevealExpired);
    advance(Duration::from_secs(30)).await;
    assert_eq!(h.clipboard.current(), None);
    assert!(h.notices().contains(&Notice::ClipboardCleared));
    // As long as the view shows the secret, and no longer.
    advance(crate::REVEAL_WINDOW - Duration::from_secs(31)).await;
    h.core.copy_uri(id).unwrap();
    advance(Duration::from_secs(1)).await;
    assert_eq!(code_err(h.core.copy_uri(id)), ErrorCode::RevealExpired);
    // Locking forgets the proof.
    h.core.reveal(id, Some(pw(MASTER)), None).await.unwrap();
    h.core.lock_vault();
    h.core.unlock(pw(MASTER)).await.unwrap();
    assert_eq!(code_err(h.core.copy_uri(id)), ErrorCode::RevealExpired);
    // A wrong password proves nothing; a clipboard that fails is said so.
    assert_eq!(code_err(h.core.reveal(id, Some(pw("wrong")), None).await), ErrorCode::WrongPassword);
    assert_eq!(code_err(h.core.copy_uri(id)), ErrorCode::RevealExpired);
    h.core.reveal(id, Some(pw(MASTER)), None).await.unwrap();
    h.clipboard.fail.store(true, Ordering::SeqCst);
    assert_eq!(code_err(h.core.copy_uri(id)), ErrorCode::ClipboardFailed);
    assert_eq!(code_err(h.core.copy_uri(Uuid::new_v4())), ErrorCode::RevealExpired);
}

#[tokio::test(start_paused = true)]
async fn a_revealed_accounts_qr_code_is_saved_as_a_private_png() {
    let h = Harness::unlocked().await;
    let id = h.core.add_uri(&otpauth("GitHub", "octocat", SECRET)).unwrap();
    assert_eq!(code_err(h.core.entry_qr_image(id, true).await), ErrorCode::RevealExpired);
    let revealed = h.core.reveal(id, Some(pw(MASTER)), None).await.unwrap();
    // The user first agrees that the image is not encrypted.
    assert_eq!(code_err(h.core.entry_qr_image(id, false).await), ErrorCode::ExportAcknowledgeNeeded);
    let image = h.core.entry_qr_image(id, true).await.unwrap();
    assert_eq!((image.name(), image.mime()), ("GitHub-qr.png", "image/png"));
    assert!(!format!("{image:?}").contains(SECRET), "no secret in a log");
    let texts = lockra_transfer::qr::decode_image(image.bytes()).unwrap();
    assert_eq!(texts.iter().map(|t| t.as_str()).collect::<Vec<_>>(), [revealed.uri.as_str()]);
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().join("shared.png");
    assert_eq!(h.core.entry_qr_write(image, path.clone()).await.unwrap(), "shared.png");
    assert_eq!(lockra_transfer::qr::decode_image(&fs::read(&path).unwrap()).unwrap()[0].as_str(), revealed.uri);
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        assert_eq!(fs::metadata(&path).unwrap().permissions().mode() & 0o777, 0o600);
    }
    // The vault may lock while the save dialog is open: nothing is written then.
    let image = h.core.entry_qr_image(id, true).await.unwrap();
    h.core.lock_vault();
    let late = dir.path().join("late.png");
    assert_eq!(code_err(h.core.entry_qr_write(image, late.clone()).await), ErrorCode::Locked);
    assert!(!late.exists());
}

#[tokio::test(start_paused = true)]
async fn a_saved_codes_name_is_the_accounts_without_what_a_file_name_cannot_hold() {
    let h = Harness::unlocked().await;
    let cases = [
        ("otpauth://totp/..%2F..%2Fetc%3A%20x?secret=GEZDGNBV&issuer=..%2F..%2Fetc", "etc-qr.png"),
        ("otpauth://totp/me%40example.com?secret=MZXW6YTBOI", "meexample.com-qr.png"),
        ("otpauth://totp/%E6%88%91%E7%9A%84%20%E9%93%B6%E8%A1%8C:x?secret=MFRGGZDF&issuer=%E6%88%91%E7%9A%84%20%E9%93%B6%E8%A1%8C", "我的-银行-qr.png"),
        ("otpauth://totp/%2A%3F%3A:%2F?secret=JBSWY3DP&issuer=%2A%3F", "account-qr.png"),
    ];
    for (uri, name) in cases {
        let id = h.core.add_uri(uri).unwrap();
        h.core.reveal(id, Some(pw(MASTER)), None).await.unwrap();
        assert_eq!(h.core.entry_qr_image(id, true).await.unwrap().name(), name, "{uri}");
    }
    let long = format!("otpauth://totp/{}:x?secret=ONSWG4TFOQ", "a".repeat(100));
    let id = h.core.add_uri(&long).unwrap();
    h.core.reveal(id, Some(pw(MASTER)), None).await.unwrap();
    assert_eq!(h.core.entry_qr_image(id, true).await.unwrap().name(), format!("{}-qr.png", "a".repeat(40)));
}
