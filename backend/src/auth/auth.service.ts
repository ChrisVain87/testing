import { ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { JwtService } from '@nestjs/jwt';
import { Prisma } from '@prisma/client';
import * as bcrypt from 'bcryptjs';
import { isClean } from '../common/text';
import { PrismaService } from '../database/prisma.service';
import { RegisterDto } from './dto/register.dto';

// Compared against when the account does not exist, so timing gives nothing away
const NOBODY = bcrypt.hashSync('nobody', 11);

@Injectable()
export class AuthService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly jwt: JwtService,
    private readonly config: ConfigService,
  ) {}

  async register(dto: RegisterDto) {
    if (!isClean(dto.username)) throw new ConflictException('Please choose another username');
    try {
      const user = await this.prisma.user.create({
        data: {
          email: dto.email.toLowerCase(), username: dto.username, passwordHash: await bcrypt.hash(dto.password, 11), adultAt: new Date(),
        },
      });
      return this.session(user.id);
    } catch (e) {
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        throw new ConflictException(
          String(e.meta?.target).includes('email') ? 'That email already has an account' : 'That username is taken',
        );
      }
      throw e;
    }
  }

  async login(email: string, password: string) {
    const user = await this.prisma.user.findUnique({ where: { email: email.toLowerCase() } });
    const ok = await bcrypt.compare(password, user?.passwordHash ?? NOBODY);
    if (!user || !ok) throw new UnauthorizedException('Wrong email or password');
    if (user.isBanned) throw new UnauthorizedException('This account is banned');
    return this.session(user.id);
  }

  async refresh(token: string) {
    try {
      const { sub } = await this.jwt.verifyAsync(token, { secret: this.config.get('jwt.refreshSecret') });
      return await this.session(sub);
    } catch {
      throw new UnauthorizedException('Please sign in again');
    }
  }

  async me(id: string) {
    const user = await this.prisma.user.findUnique({
      where: { id },
      select: { id: true, username: true, email: true, isBanned: true, adultAt: true, creature: { select: { id: true } } },
    });
    if (!user || user.isBanned) throw new UnauthorizedException();
    return { id: user.id, username: user.username, email: user.email, hasCreature: !!user.creature, adult: !!user.adultAt };
  }

  /** For accounts from before we asked. */
  async confirmAdult(id: string) {
    await this.prisma.user.updateMany({ where: { id, adultAt: null }, data: { adultAt: new Date() } });
    return this.me(id);
  }

  private async session(id: string) {
    const user = await this.me(id);
    const sign = (secret: string, expiresIn: string) =>
      this.jwt.signAsync({ sub: id }, { secret: this.config.get(secret), expiresIn: this.config.get(expiresIn) });
    return {
      user,
      accessToken: await sign('jwt.secret', 'jwt.expiresIn'),
      refreshToken: await sign('jwt.refreshSecret', 'jwt.refreshExpiresIn'),
    };
  }
}
