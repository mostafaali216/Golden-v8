/** الرقم المعروض للبلاغ: رقم الشركة الأم إن وُجد، وإلا رقم الأوردر في النظام */
export const orderNo = o => (o && (o.globalVisitNumber || o.orderNumber)) ?? o?.id ?? o?.orderId ?? "";
