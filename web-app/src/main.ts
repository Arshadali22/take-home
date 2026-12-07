import { provideHttpClient } from '@angular/common/http';
import { bootstrapApplication } from '@angular/platform-browser';
import { Dashboard } from './dashboard';

void bootstrapApplication(Dashboard, { providers: [provideHttpClient()] });
