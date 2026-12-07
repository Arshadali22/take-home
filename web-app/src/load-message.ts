import { Component, input } from '@angular/core';
import type { LoadState } from './usage-api';

@Component({
  selector: 'app-load-message',
  template: `
    @let request = state();
    @if (request.kind === 'error') {
      <div class="alert alert-danger mb-0" role="alert">{{ failure() }} {{ request.message }}</div>
    } @else if (request.kind === 'loading' || empty()) {
      <div class="d-flex align-items-center gap-2 text-body-secondary py-1" role="status">
        @if (request.kind === 'loading') {
          <span class="spinner-border spinner-border-sm" aria-hidden="true"></span>{{ loading() }}
        } @else {
          {{ empty() }}
        }
      </div>
    }
  `,
})
export class LoadMessage {
  readonly state = input.required<LoadState<unknown>>();
  readonly loading = input.required<string>();
  readonly failure = input.required<string>();
  readonly empty = input('');
}
