import { Injectable } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** Lets everyone in, and says who it is when they are signed in. */
@Injectable()
export class OptionalAuthGuard extends AuthGuard('jwt') {
  handleRequest<T>(_error: unknown, user: T): T {
    return (user || null) as T;
  }
}
