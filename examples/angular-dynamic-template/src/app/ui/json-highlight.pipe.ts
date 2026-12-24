import { Pipe, PipeTransform } from '@angular/core';
import { Json } from '../template/json';

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

/** Pretty-printed JSON with a class per token, for `[innerHTML]`. */
@Pipe({ name: 'jsonHighlight', standalone: true })
export class JsonHighlightPipe implements PipeTransform {
  transform(value: Json | undefined): string {
    if (value === undefined) return '';
    return escape(JSON.stringify(value, null, 2)).replace(
      /("(?:\\.|[^"\\])*")(\s*:)?|\b(true|false|null)\b|-?\d+(?:\.\d+)?/g,
      (match, text: string | undefined, colon: string | undefined, word: string | undefined) => {
        if (text) {
          return colon
            ? `<span class="j-key">${text}</span>${colon}`
            : `<span class="j-string">${text}</span>`;
        }
        return `<span class="${word ? 'j-word' : 'j-number'}">${match}</span>`;
      }
    );
  }
}
