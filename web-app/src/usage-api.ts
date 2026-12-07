import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { inject, Injectable } from '@angular/core';
import { catchError, map, Observable, of, startWith } from 'rxjs';
import type { DataQualityResponse, ServicesResponse, SummaryResponse, UsageResponse } from '../../backend-app/src/usage/dto/responses';

export type LoadState<T> = { kind: 'loading' } | { kind: 'ready'; data: T } | { kind: 'error'; message: string };
export interface UsageFilters {
  service: string;
  from: string;
  to: string;
}

@Injectable({ providedIn: 'root' })
export class UsageApi {
  private readonly http = inject(HttpClient);

  services() {
    return this.get<ServicesResponse>('services');
  }

  summary(filters: UsageFilters) {
    return this.get<SummaryResponse>('summary', filters);
  }

  usage(filters: UsageFilters) {
    return this.get<UsageResponse>('usage', filters);
  }

  quality() {
    return this.get<DataQualityResponse>('data-quality');
  }

  private get<T>(path: string, filters?: UsageFilters): Observable<LoadState<T>> {
    const params = Object.fromEntries(Object.entries(filters ?? {}).filter(([, value]) => value !== ''));
    return this.http.get<T>(`/api/${path}`, { params }).pipe(
      map((data): LoadState<T> => ({ kind: 'ready', data })),
      catchError((error: unknown) => {
        const status = error instanceof HttpErrorResponse ? error.status : 0;
        const body = error instanceof HttpErrorResponse ? error.error as { message?: unknown } | null : null;
        const message = body?.message;
        const detail = Array.isArray(message) ? message.join(' ') : typeof message === 'string' ? message : '';
        return of<LoadState<T>>({ kind: 'error', message: detail || (status ? `HTTP ${status}` : 'Connection failed.') });
      }),
      startWith<LoadState<T>>({ kind: 'loading' }),
    );
  }
}
