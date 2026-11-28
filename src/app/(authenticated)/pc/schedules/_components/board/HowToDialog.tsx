"use client";

import { useEffect, useRef } from "react";
import styles from "./board.module.css";

/**
 * 配置盤の使い方(3 ステップ)。初回は自動で開き、「? 使い方」でいつでも開ける。
 * <dialog> の showModal() を使うので、フォーカスの閉じ込め・Esc で閉じる・背景の操作不可はブラウザが行う。
 */
export function HowToDialog({
  open,
  firstTime,
  fontClassName,
  onClose,
}: {
  open: boolean;
  /** 初回表示か(ボタンの文言を「はじめる」にする) */
  firstTime: boolean;
  /** dialog は最上位レイヤーに出るため、書体を明示的に渡す */
  fontClassName: string;
  onClose: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const dialog = ref.current;
    if (!dialog) return;
    if (open && !dialog.open) dialog.showModal();
    if (!open && dialog.open) dialog.close();
  }, [open]);

  return (
    <dialog
      ref={ref}
      className={`${styles.coach} ${fontClassName}`}
      aria-labelledby="board-howto-title"
      onClose={onClose}
      onClick={(e) => {
        // 背景(dialog 自身)を押したら閉じる
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className={styles.coachBody}>
      <h2 id="board-howto-title">配置盤の使い方</h2>
      <p className={styles.coachLead}>事務所の配置ボードと同じ感覚で、人を現場に置いていきます。</p>
      <ol className={styles.coachSteps}>
        <li>
          <div>
            <b>上の「やること」を上から押す</b>
            <p>「○○を入れる」などのボタンを押すだけで、足りない現場が埋まります。いちばん簡単な使い方です。</p>
            <div className={styles.demo} aria-hidden>
              <span className={styles.demoTok}>＋ 清水 亮を入れる</span>
            </div>
          </div>
        </li>
        <li>
          <div>
            <b>自分で動かすとき:人を押して → 空き枠を押す</b>
            <p>
              人(駒)を押すと選択中になり、赤い斜線の枠が点滅します。そこを押せば配置完了です。パソコンならドラッグでも動かせます。
            </p>
            <div className={styles.demo} aria-hidden>
              <span className={styles.demoTok}>
                <i>清</i>清水 亮
              </span>
              <span>→</span>
              <span className={styles.demoSlot}>ここに置く</span>
            </div>
          </div>
        </li>
        <li>
          <div>
            <b>オレンジの線は「同じ人が 2 つの現場にいる」しるし</b>
            <p>線で結ばれた 2 つの駒は同じ人です。「やること」で残す現場を押すと、もう一方から外れます。</p>
            <div className={styles.demo} aria-hidden>
              <span className={styles.demoTok}>
                <i>鈴</i>鈴木 大輔
              </span>
              <span className={styles.demoLine} />
              <span className={styles.demoTok}>
                <i>鈴</i>鈴木 大輔
              </span>
            </div>
          </div>
        </li>
      </ol>
      <button type="button" className={styles.coachGo} onClick={onClose} autoFocus>
        {firstTime ? "はじめる" : "閉じる"}
      </button>
      </div>
    </dialog>
  );
}
