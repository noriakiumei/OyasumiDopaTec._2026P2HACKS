import Image from "next/image";
import { useEffect, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { LIMITS } from "@/lib/page-input";
import type { Item } from "@/lib/types";
import { PersonAvatar } from "./person-avatar";

const holdDelay = 180;
const moveThreshold = 6;
const scrollEdge = 72;
const maxScrollSpeed = 0.85;

type Drag = {
  pointerId: number;
  from: number;
  startY: number;
  currentY: number;
  startScrollY: number;
  held: boolean;
  timer: number;
  frame?: number;
};
type LiftedCard = { from: number; target: number; offsetY: number };

export function TrackList({ items, onChange, isPerson = false, editKey }: {
  items: Item[];
  onChange: (items: Item[]) => void;
  isPerson?: boolean;
  editKey?: string;
}) {
  const list = useRef<HTMLOListElement>(null);
  const drag = useRef<Drag>(null);
  const [lifted, setLifted] = useState<LiftedCard>();

  useEffect(() => () => {
    if (drag.current) stopDragTimers(drag.current);
  }, []);

  function move(from: number, to: number) {
    if (from === to || to < 0 || to >= items.length) return;
    const next = items.slice();
    const [item] = next.splice(from, 1);
    next.splice(to, 0, item);
    onChange(next);
  }

  function targetAt(y: number) {
    if (!list.current) return -1;
    const top = list.current.getBoundingClientRect().top;
    const rows = Array.from(list.current.children) as HTMLLIElement[];
    // Use the layout positions even while the held card is visually moving.
    const index = rows.findIndex((row) => y <= top + row.offsetTop + row.offsetHeight);
    return index < 0 ? rows.length - 1 : index;
  }

  function updateLifted(gesture: Drag) {
    setLifted({
      from: gesture.from,
      target: targetAt(gesture.currentY),
      offsetY: gesture.currentY - gesture.startY + window.scrollY - gesture.startScrollY,
    });
  }

  function lift(gesture: Drag) {
    window.clearTimeout(gesture.timer);
    gesture.held = true;
    updateLifted(gesture);

    let previousTime: number | undefined;
    function scroll(time: number) {
      if (drag.current !== gesture || !list.current) return;
      const elapsed = Math.max(0, Math.min(time - (previousTime ?? time), 32));
      previousTime = time;
      const viewport = window.visualViewport;
      const top = viewport?.offsetTop ?? 0;
      const height = viewport?.height ?? window.innerHeight;
      const bottom = top + height;
      const edge = Math.min(scrollEdge, height / 4);
      const up = Math.max(0, top + edge - gesture.currentY);
      const down = Math.max(0, gesture.currentY - (bottom - edge));
      if (up || down) {
        const bounds = list.current.getBoundingClientRect();
        const available = up ? top - bounds.top : bounds.bottom - bottom;
        if (available > 0) {
          const strength = Math.min(1, (up || down) / edge);
          const distance = Math.min(Math.ceil(strength * maxScrollSpeed * elapsed), Math.ceil(available));
          const before = window.scrollY;
          window.scrollBy({ top: up ? -distance : distance, behavior: "instant" });
          if (window.scrollY !== before) updateLifted(gesture);
        }
      }
      gesture.frame = window.requestAnimationFrame(scroll);
    }
    gesture.frame = window.requestAnimationFrame(scroll);
  }

  function start(event: PointerEvent<HTMLButtonElement>, index: number) {
    if (!event.isPrimary || event.button !== 0 || drag.current || items.length < 2) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    const gesture: Drag = {
      pointerId: event.pointerId, from: index, startY: event.clientY, currentY: event.clientY,
      startScrollY: window.scrollY, held: false,
      timer: window.setTimeout(() => lift(gesture), holdDelay),
    };
    drag.current = gesture;
  }

  function cancel(event: PointerEvent<HTMLButtonElement>) {
    if (drag.current?.pointerId !== event.pointerId) return;
    stopDragTimers(drag.current);
    drag.current = null;
    setLifted(undefined);
  }

  function dragOver(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    gesture.currentY = event.clientY;
    if (gesture.held) updateLifted(gesture);
    else if (Math.abs(event.clientY - gesture.startY) >= moveThreshold) lift(gesture);
  }

  function drop(event: PointerEvent<HTMLButtonElement>) {
    const gesture = drag.current;
    if (!gesture || gesture.pointerId !== event.pointerId) return;
    if (gesture.held) move(gesture.from, targetAt(event.clientY));
    cancel(event);
  }

  function moveWithKeyboard(event: KeyboardEvent<HTMLButtonElement>, index: number) {
    if (event.key !== "ArrowUp" && event.key !== "ArrowDown") return;
    event.preventDefault();
    move(index, index + (event.key === "ArrowUp" ? -1 : 1));
  }

  return (
    <section aria-labelledby="selected-tracks-heading" className="space-y-3">
      <div className="flex items-baseline justify-between gap-2">
        <h2 id="selected-tracks-heading" className="font-serif text-xl">{isPerson ? "選んだ人" : "選んだ曲"}</h2>
        <p className="text-sm text-muted">{items.length} / {LIMITS.items} {isPerson ? "人" : "曲"}</p>
      </div>
      {items.length === 0 && <p className="rounded-xl border border-dashed border-line p-4 text-sm text-muted">{isPerson ? "名前を入力して大切な人を追加できます。" : "お試し曲や「曲を探す」から曲を追加できます。"}</p>}
      {items.length > 1 && <>
        <p className="text-sm text-muted">左上の持ち手を上下にドラッグして並べ替えられます。</p>
        <p id="track-sort-keyboard" className="sr-only">キーボードでは持ち手にフォーカスして上下の矢印キーを押します。</p>
      </>}
      <ol ref={list} className="relative isolate space-y-3">
        {items.map((item, index) => {
          const held = lifted?.from === index ? lifted : undefined;
          const highlight = held || lifted?.target === index;
          return (
            <li key={item.id}
              data-dragging={held ? "true" : undefined}
              style={held ? { transform: `translateY(${held.offsetY - 4}px)` } : undefined}
              className={`relative space-y-3 rounded-xl border bg-card motion-safe:transition-[scale,box-shadow] motion-safe:duration-150 ${index === 0 ? "p-4" : "p-3"} ${highlight ? "border-accent ring-1 ring-accent" : "border-line"} ${held ? "z-10 shadow-2xl motion-safe:scale-[1.02]" : ""}`}>
              <div className="flex items-center gap-3">
                {items.length > 1 && <button type="button" aria-label={`${item.title}の並べ替え用の持ち手`}
                  aria-describedby="track-sort-keyboard"
                  className="flex size-12 shrink-0 touch-none cursor-grab select-none items-center justify-center rounded-lg border border-line text-muted active:cursor-grabbing [-webkit-touch-callout:none]"
                  onPointerDown={(event) => start(event, index)} onPointerMove={dragOver} onPointerUp={drop}
                  onKeyDown={(event) => moveWithKeyboard(event, index)}
                  onPointerCancel={cancel} onLostPointerCapture={cancel} onContextMenu={(event) => event.preventDefault()}>
                  <span aria-hidden="true">⠿</span>
                </button>}
                {isPerson ? <PersonAvatar imageUrl={item.imageUrl} editKey={editKey} size={index === 0 ? 64 : 40} label={`${item.title}の画像`} /> : item.imageUrl && <Image unoptimized draggable={false} src={item.imageUrl} alt="" width={index === 0 ? 64 : 40} height={index === 0 ? 64 : 40} className="shrink-0 rounded-md" />}
                <div className="min-w-0 flex-1 wrap-anywhere">
                  {index === 0 && <p className="text-xs font-bold text-accent">{isPerson ? "いちばん大切な人" : "いちばんの一曲"}</p>}
                  <p className={index === 0 ? "font-serif text-xl font-bold" : "font-bold"}>{item.title}</p>
                  {item.subtitle && <p className="text-sm text-muted">{item.subtitle}</p>}
                </div>
                <button type="button" aria-label={`${item.title}を外す`} className="min-h-11 shrink-0 self-start px-2 text-sm text-muted underline"
                  onClick={() => onChange(items.filter((track) => track.id !== item.id))}>外す</button>
              </div>
              {isPerson && <label className="flex flex-col gap-1 text-sm">
                <span className="text-muted">公開ページでの名前の表示</span>
                <select aria-label={`${item.title}の名前の表示`} value={item.personDisplay ?? "name"}
                  onChange={(event) => {
                    const personDisplay = event.target.value as NonNullable<Item["personDisplay"]>;
                    onChange(items.map((entry) => entry.id === item.id ? { ...entry, personDisplay } : entry));
                  }}
                  className="min-h-11 rounded-lg border border-line bg-paper px-3">
                  <option value="name">名前を表示</option>
                  <option value="initials">イニシャルで表示</option>
                  <option value="hidden">名前を出さない</option>
                </select>
              </label>}
              <label className="block space-y-1 text-sm">
                <span className="flex justify-between gap-2 text-muted"><span>{isPerson ? "思い出の一言" : "一言"}</span><span>{item.comment.length} / {LIMITS.comment}</span></span>
                <textarea aria-label={`${item.title}への一言`} value={item.comment} maxLength={LIMITS.comment} rows={2}
                  className="block w-full resize-y rounded-lg border border-line bg-paper px-3 py-2 text-base"
                  onChange={(event) => {
                    const comment = event.target.value;
                    onChange(items.map((track) => track.id === item.id ? { ...track, comment } : track));
                  }} />
              </label>
            </li>
          );
        })}
      </ol>
    </section>
  );
}

function stopDragTimers(gesture: Drag) {
  window.clearTimeout(gesture.timer);
  if (gesture.frame !== undefined) window.cancelAnimationFrame(gesture.frame);
}
