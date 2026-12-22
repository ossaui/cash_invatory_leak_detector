import QRCode from "qrcode";
import { notFound } from "next/navigation";
import { session } from "@/lib/auth";
export const dynamic = "force-dynamic";
export default async function Payment() {
  if (process.env.ENABLE_PAYMENTS !== "true" || !(await session())) notFound();
  const address = "nn0242941-1@oksbi";
  const query = new URLSearchParams({ pa: address, pn: "Ambar Gurav", cu: "INR" })
    .toString()
    .replaceAll("+", "%20");
  const link = "upi://pay?" + query;
  const qr = await QRCode.toDataURL(link, { width: 300 });
  return (
    <main className="standalone">
      <a href="/portal">← Portal</a>
      <h1>
        Pay by <em>UPI</em>
      </h1>
      <p>
        Scan with your UPI app or open a payment link below. Check the recipient and enter the
        agreed amount in your app.
      </p>
      <img className="qr" width="220" height="220" alt="UPI payment QR" src={qr} />
      <p>{address}</p>
      <div className="row">
        <a className="btn primary" href={"tez://upi/pay?" + query}>
          Google Pay
        </a>
        <a className="btn" href={link}>
          Open UPI
        </a>
      </div>
      <p>Payments are confirmed manually. Opening this page does not confirm payment.</p>
    </main>
  );
}
