import { IsInt, IsNotEmpty, IsOptional, IsString, Max, MaxLength, Min } from 'class-validator';

export class ConfirmResolutionDto {
  @IsString({ message: 'رقم الشكوى يجب أن يكون نصاً' })
  @IsNotEmpty({ message: 'يرجى تقديم رقم الشكوى' })
  ticketNumber: string;

  @IsString({ message: 'بيانات التحقق يجب أن تكون نصاً' })
  @IsNotEmpty({ message: 'يرجى إدخال آخر 4 أرقام من رقم الهاتف أو البريد الإلكتروني المسجل للتحقق' })
  verification: string;

  @IsInt({ message: 'التقييم يجب أن يكون رقماً صحيحاً بين 1 و 5' })
  @Min(1, { message: 'أقل تقييم مسموح هو نجمة واحدة (1)' })
  @Max(5, { message: 'أعلى تقييم مسموح هو 5 نجوم (5)' })
  rating: number;

  @IsOptional()
  @IsString({ message: 'ملاحظات الطالب يجب أن تكون نصاً' })
  @MaxLength(500, { message: 'ملاحظات الطالب يجب ألا تتجاوز 500 حرف' })
  feedback?: string;
}
