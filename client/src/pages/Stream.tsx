import { Navbar } from "../components/Navbar.tsx";
import { Footer } from "../components/Footer.tsx";

export const Stream = () => {
    return (
        <section className="w-screen h-full">
          <Navbar />
            <iframe src="https://shoewiki.click/f596f98r-4989" width="100%" height="100%" scrolling="no" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowFullScreen></iframe>
          <Footer />
        </section>
    );
}