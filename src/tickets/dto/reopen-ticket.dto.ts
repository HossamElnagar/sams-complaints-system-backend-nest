import { IsNotEmpty, IsString, MaxLength, MinLength } from 'class-validator';

export class ReopenTicketDto {
  @IsString({ message: 'رقم الشكوى يجب أن يكون نصاً' })
  @IsNotEmpty({ message: 'يرجى تقديم رقم الشكوى' })
  ticketNumber: string;

  @IsString({ message: 'بيانات التحقق يجب أن تكون نصاً' })
  @IsNotEmpty({ message: 'يرجى إدخال آخر 4 أرقام من رقم الهاتف أو البريد الإلكتروني المسجل للتحقق' })
  verification: string;

  @IsString({ message: 'سبب إعادة الفتح يجب أن يكون نصاً' })
  @IsNotEmpty({ message: 'يرجى كتابة سبب واضح لإعادة فتح الشكوى' })
  @MinLength(15, { message: 'سبب إعادة الفتح إلزامي ويجب ألا يقل عن 15 حرفاً لتوضيح سبب عدم حل المشكلة' })
  @MaxLength(1000, { message: 'سبب إعادة الفتح يجب ألا يتجاوز 1000 حرف' })
  reason: string;
}
