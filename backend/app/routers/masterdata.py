"""Phase 6 — suppliers, purchase orders and goods receipts (mock ERP data source)."""

from datetime import date
from decimal import Decimal

from fastapi import APIRouter, Depends
from pydantic import BaseModel, Field, field_validator
from sqlalchemy import func, select
from sqlalchemy.orm import Session

from .. import audit, services
from ..deps import Ctx, get_db, require
from ..domain.validation import is_valid_vat_id
from ..errors import ApiError
from ..models import GoodsReceipt, GRLine, Invoice, PurchaseOrder, Supplier
from ..permissions import Perm

router = APIRouter(tags=["master data"])


@router.get("/suppliers")
def suppliers(ctx: Ctx = Depends(require(Perm.MASTERDATA_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(Supplier).where(Supplier.tenant_id == ctx.tenant_id).order_by(Supplier.name)).scalars()
    return [{"id": str(x.id), "name": x.name, "vat_id": x.vat_id, "city": x.city, "category": x.category} for x in rows]


class SupplierIn(BaseModel):
    name: str = Field(min_length=2, max_length=200)
    vat_id: str = Field(max_length=20)
    city: str = Field(default="", max_length=100)
    category: str = Field(default="", max_length=100)

    @field_validator("vat_id")
    @classmethod
    def _vat(cls, v: str) -> str:
        v = v.replace(" ", "").upper()
        if not is_valid_vat_id(v):
            raise ValueError("Invalid VAT ID format")
        return v


@router.post("/suppliers", status_code=201)
def create_supplier(body: SupplierIn, ctx: Ctx = Depends(require(Perm.MASTERDATA_WRITE)), s: Session = Depends(get_db)):
    if s.execute(select(Supplier).where(Supplier.tenant_id == ctx.tenant_id, Supplier.vat_id == body.vat_id)).first():
        raise ApiError(409, "exists", "A supplier with this VAT ID already exists.")
    sup = Supplier(tenant_id=ctx.tenant_id, **body.model_dump())
    s.add(sup)
    s.flush()
    audit.record(s, ctx.tenant_id, "supplier.created", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="supplier", entity_id=str(sup.id), detail=f"{sup.name} ({sup.vat_id})")
    return {"id": str(sup.id)}


def _received(s: Session, tenant_id, po: PurchaseOrder) -> dict[str, Decimal]:
    rows = s.execute(select(GRLine.po_line_id, func.sum(GRLine.quantity)).join(GoodsReceipt, GoodsReceipt.id == GRLine.gr_id)
                     .where(GoodsReceipt.tenant_id == tenant_id, GoodsReceipt.po_id == po.id).group_by(GRLine.po_line_id)).all()
    return {str(k): Decimal(v) for k, v in rows}


def _po_out(s: Session, tenant_id, po: PurchaseOrder) -> dict:
    rec = _received(s, tenant_id, po)
    grs = s.execute(select(GoodsReceipt).where(GoodsReceipt.po_id == po.id).order_by(GoodsReceipt.received_date)).scalars().all()
    invs = s.execute(select(Invoice.display_id, Invoice.status).where(Invoice.tenant_id == tenant_id,
                                                                      func.upper(Invoice.po_number) == po.number.upper())).all()
    return {
        "number": po.number, "supplier": po.supplier.name, "supplier_vat_id": po.supplier.vat_id,
        "order_date": po.order_date.isoformat(), "buyer": po.buyer, "status": po.status,
        "lines": [{"id": str(l.id), "line_no": l.line_no, "sku": l.sku, "description": l.description,
                   "quantity": str(l.quantity), "received": str(rec.get(str(l.id), Decimal(0))), "unit": l.unit,
                   "unit_price_cents": l.unit_price_cents, "vat_rate": str(l.vat_rate)} for l in po.lines],
        "goods_receipts": [{"number": g.number, "date": g.received_date.isoformat(), "received_by": g.received_by,
                            "lines": [{"po_line_id": str(x.po_line_id), "quantity": str(x.quantity)} for x in g.lines]} for g in grs],
        "invoices": [{"id": d, "status": st} for d, st in invs],
    }


@router.get("/purchase-orders")
def purchase_orders(ctx: Ctx = Depends(require(Perm.MASTERDATA_READ)), s: Session = Depends(get_db)):
    rows = s.execute(select(PurchaseOrder).where(PurchaseOrder.tenant_id == ctx.tenant_id).order_by(PurchaseOrder.number)).scalars()
    return [_po_out(s, ctx.tenant_id, p) for p in rows]


@router.get("/purchase-orders/{number}")
def purchase_order(number: str, ctx: Ctx = Depends(require(Perm.MASTERDATA_READ)), s: Session = Depends(get_db)):
    po = s.execute(select(PurchaseOrder).where(PurchaseOrder.tenant_id == ctx.tenant_id,
                                               func.upper(PurchaseOrder.number) == number.upper())).scalar_one_or_none()
    if not po:
        raise ApiError(404, "not_found", f"Purchase order {number} not found.")
    return _po_out(s, ctx.tenant_id, po)


class GRLineIn(BaseModel):
    po_line_id: str
    quantity: Decimal = Field(gt=0, max_digits=14, decimal_places=3)


class GoodsReceiptIn(BaseModel):
    po_number: str
    received_date: date
    lines: list[GRLineIn] = Field(min_length=1, max_length=200)


@router.post("/goods-receipts", status_code=201)
def post_goods_receipt(body: GoodsReceiptIn, ctx: Ctx = Depends(require(Perm.MASTERDATA_WRITE)), s: Session = Depends(get_db)):
    po = s.execute(select(PurchaseOrder).where(PurchaseOrder.tenant_id == ctx.tenant_id,
                                               func.upper(PurchaseOrder.number) == body.po_number.upper())).scalar_one_or_none()
    if not po:
        raise ApiError(404, "not_found", f"Purchase order {body.po_number} not found.")
    if body.received_date > date.today():
        raise ApiError(422, "future_date", "Receipt date cannot be in the future.")
    valid = {str(l.id): l for l in po.lines}
    rec = _received(s, ctx.tenant_id, po)
    for gl in body.lines:
        pl = valid.get(gl.po_line_id)
        if not pl:
            raise ApiError(422, "invalid_line", "Line does not belong to this purchase order.")
        if rec.get(gl.po_line_id, Decimal(0)) + gl.quantity > pl.quantity * Decimal("1.10"):
            raise ApiError(422, "over_receipt", f"Receipt for '{pl.description}' would exceed the ordered quantity by more than 10%.")
    count = s.execute(select(func.count()).select_from(GoodsReceipt).where(GoodsReceipt.tenant_id == ctx.tenant_id)).scalar_one()
    gr = GoodsReceipt(tenant_id=ctx.tenant_id, number=f"WE-{date.today():%Y}-{count + 1:04d}", po_id=po.id,
                      received_date=body.received_date, received_by=ctx.name,
                      lines=[GRLine(tenant_id=ctx.tenant_id, po_line_id=valid[l.po_line_id].id, quantity=l.quantity) for l in body.lines])
    s.add(gr)
    s.flush()
    audit.record(s, ctx.tenant_id, "goods_receipt.posted", actor_id=ctx.user_id, actor_name=ctx.name, actor_role=ctx.role,
                 entity_type="goods_receipt", entity_id=gr.number, detail=f"{gr.number} for {po.number}: {len(body.lines)} line(s).")
    released = services.recheck_on_hold(s, ctx.tenant_id, po.number)
    return {"number": gr.number, "rechecked_invoices": released}
