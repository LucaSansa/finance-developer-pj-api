import { Body, Controller, Post, Res, UseGuards } from '@nestjs/common';
import { AuthService } from './auth.service';
import { LoginDto } from './dto/login.dto';
import {
  ApiBearerAuth,
  ApiCookieAuth,
  ApiCreatedResponse,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import { LoginResponseDto } from './dto/login-response.dto';
import { RefreshResponseDto } from './dto/refresh-response.dto';
import { CurrentUser } from './decorators/user.decorator';
import { JwtAuthGuard } from './guards/jwt-auth.guard';
import { JwtRefreshGuard } from './guards/jwt-refresh.guard';
import { type Response } from 'express';
import { verifyEmailDto } from './dto/verify-email.dto';
import { ResendVerificationEmailDto } from './dto/resend-verification-email.dto';
import { ForgotPasswordDto } from './dto/forgot-password.dto';
import { ResetPasswordDto } from './dto/reset-password.dto';
import { ConfirmEmailChangeDto } from '../user/dto/confirm-email-change.dto';
import { MessageResponseDto } from '../../common/dto/message-response.dto';

const COOKIE_OPTIONS = {
  httpOnly: true,
  secure: process.env.NODE_ENV === 'production', // só HTTPS em prod
  sameSite: 'strict' as const,
  maxAge: 1 * 24 * 60 * 60 * 1000, // 1 dia em ms (deve bater com JWT_REFRESH_EXPIRES_IN)
  path: '/',
};

@Controller('auth')
@ApiTags('Auth')
export class AuthController {
  constructor(private readonly authService: AuthService) {}

  @Post('login')
  @ApiOperation({ summary: 'Realiza login e retorna o token JWT' })
  @ApiCreatedResponse({ type: LoginResponseDto })
  async login(
    @Body() dto: LoginDto,
    @Res({ passthrough: true }) res: Response,
  ) {
    const { refresh_token, ...response } = await this.authService.login(dto);
    res.cookie('refresh_token', refresh_token, COOKIE_OPTIONS);
    return response;
  }

  @Post('refresh')
  @UseGuards(JwtRefreshGuard)
  @ApiOperation({
    summary: 'Gera novo par de tokens — invalida o refresh token anterior',
  })
  @ApiCookieAuth('refreshToken')
  @ApiCreatedResponse({ type: RefreshResponseDto })
  async refresh(
    @CurrentUser() user: { id: string; email: string; refreshToken: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    const { refresh_token, ...response } = await this.authService.refresh(
      user.id,
      user.email,
      user.refreshToken,
    );

    res.cookie('refresh_token', refresh_token, COOKIE_OPTIONS);

    return response;
  }

  @Post('logout')
  @UseGuards(JwtAuthGuard)
  @ApiBearerAuth()
  @ApiOperation({ summary: 'Logout — invalida o refresh token no servidor' })
  @ApiCreatedResponse({
    type: MessageResponseDto,
    examples: {
      success: {
        summary: 'Logout realizado',
        value: { message: 'Logout realizado com sucesso' },
      },
    },
  })
  logout(
    @CurrentUser() user: { id: string },
    @Res({ passthrough: true }) res: Response,
  ) {
    res.clearCookie('refresh_token', { path: '/' });

    return this.authService.logout(user.id);
  }

  @Post('verify-email')
  @ApiOperation({
    summary: 'Confirma o e-mail usando o token recebido no link',
  })
  @ApiCreatedResponse({
    type: MessageResponseDto,
    examples: {
      success: {
        summary: 'E-mail confirmado',
        value: {
          message: 'E-mail confirmado com sucesso. Você já pode fazer login.',
        },
      },
    },
  })
  verifyEmailRegistered(@Body() dto: verifyEmailDto) {
    return this.authService.verifyEmailRegistered(dto);
  }

  @Post('resend-verification-email')
  @ApiOperation({ summary: 'Reenvia o link de confirmação de e-mail' })
  @ApiCreatedResponse({
    type: MessageResponseDto,
    examples: {
      success: {
        summary: 'Solicitação aceita',
        value: {
          message:
            'Se existir uma conta pendente para este e-mail, enviamos uma nova confirmação.',
        },
      },
    },
  })
  resendVerificationRegisterEmail(@Body() dto: ResendVerificationEmailDto) {
    return this.authService.resendVerificationRegisterEmail(dto);
  }

  @Post('forgot-password')
  @ApiOperation({
    summary:
      'Envia um e-mail de recuperação de senha seguro para o e-mail solicitado',
  })
  @ApiCreatedResponse({
    type: MessageResponseDto,
    examples: {
      success: {
        summary: 'Solicitação aceita',
        value: {
          message:
            'Se o e-mail informado estiver cadastrado, enviamos um link para redefinição de senha.',
        },
      },
    },
  })
  forgotPassword(@Body() dto: ForgotPasswordDto) {
    return this.authService.forgotPassword(dto);
  }

  @Post('reset-password')
  @ApiOperation({
    summary:
      'Aplica a redefinição de senha do usuário usando o token de verificação e a nova senha',
  })
  @ApiCreatedResponse({
    type: MessageResponseDto,
    examples: {
      success: {
        summary: 'Senha redefinida',
        value: {
          message:
            'Sua senha foi redefinida com sucesso. Você já pode fazer login com as novas credenciais.',
        },
      },
    },
  })
  resetPassword(@Body() dto: ResetPasswordDto) {
    return this.authService.resetPassword(dto);
  }

  @Post('confirm-email-change')
  @ApiOperation({
    summary:
      'Confirma a troca de e-mail usando o token enviado ao novo endereço',
  })
  @ApiCreatedResponse({
    type: MessageResponseDto,
    examples: {
      success: {
        summary: 'E-mail atualizado',
        value: {
          message: 'Email da conta atualizado e confirmado com sucesso',
        },
      },
    },
  })
  confirmEmailChange(@Body() dto: ConfirmEmailChangeDto) {
    return this.authService.confirmEmailChange(dto);
  }
}
