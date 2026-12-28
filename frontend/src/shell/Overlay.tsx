import type { HTMLAttributes } from "react";
import { createPortal } from "react-dom";

/**
 * Окно поверх экрана. Живёт вне .stage: у страниц есть transform, и position: fixed внутри них
 * отсчитывается от страницы, а не от экрана — низ окна с кнопками срезался.
 */
export default function Overlay(props: HTMLAttributes<HTMLDivElement>) {
  return createPortal(<div role="dialog" aria-modal="true" {...props} />, document.fullscreenElement ?? document.body);
}
