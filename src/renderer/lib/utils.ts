import { clsx, type ClassValue } from 'clsx';
import { twMerge } from 'tailwind-merge';

/**
 * shadcn/ui 표준 클래스명 결합 유틸.
 * `clsx`로 조건부 클래스를 합치고, `tailwind-merge`로 충돌하는 Tailwind 유틸을 정리한다.
 */
export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}
