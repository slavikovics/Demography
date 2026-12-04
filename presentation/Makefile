TEX = xelatex -interaction=nonstopmode -halt-on-error
SCREENSHOTS = $(wildcard screenshots/*.png)

.PHONY: all preview clean

all: main.pdf

main.pdf: main.tex theme.tex authors.tex slides/01_intro_arch.tex slides/02_math_models.tex slides/03_screenshots.tex slides/04_results_end.tex $(SCREENSHOTS)
	$(TEX) main.tex
	$(TEX) main.tex

preview: main.pdf
	mkdir -p preview
	pdftoppm -png -r 150 main.pdf preview/slide

clean:
	rm -rf main.aux main.log main.nav main.out main.snm main.toc main.vrb preview
