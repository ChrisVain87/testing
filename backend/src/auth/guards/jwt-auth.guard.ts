import { ExecutionContext, ForbiddenException, Injectable, UnauthorizedException } from '@nestjs/common';
import { AuthGuard } from '@nestjs/passport';

/** Signed in, and declared to be an adult. Only the account pages work before that. */
@Injectable()
export class JwtAuthGuard extends AuthGuard('jwt') {
  handleRequest<T>(error: unknown, user: T, _info: unknown, context: ExecutionContext): T {
    if (error || !user) throw error || new UnauthorizedException();
    const path = context.switchToHttp().getRequest<{ path: string }>().path;
    if (!(user as { adult?: boolean }).adult && !path.startsWith('/api/auth/')) throw new ForbiddenException('Please confirm first that you are 18 or older');
    return user;
  }
}
